import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Catalog, type Change, compareModules, getModule, type KitModule, ruleIds } from "../catalog.ts";
import { type Decision, readDecisions } from "../decisions.ts";
import { detectStacks } from "../detect.ts";
import { installedPath } from "../install.ts";
import { type LockedModule, readLock } from "../lock.ts";
import type { Place } from "../place.ts";
import type { DecisionRecord } from "../records.ts";
import { loadRelease, newestRelease } from "../release.ts";
import { indent, KitError, type Output, readText, run, unifiedDiff, writeText } from "../util.ts";
import { describeCheck } from "./add.ts";
import { sortChanges } from "./status.ts";

export interface DiffOptions {
	to?: number;
	apply?: boolean;
}

type Action = "replace" | "merge" | "current" | "missing" | "remove" | "keep";
interface FilePlan {
	path: string;
	action: Action;
	conflicts: number;
	upstream: string;
	/** What --apply writes. Undefined deletes the file. */
	result: string | undefined;
}

export function diff(running: Catalog, place: Place, id: string | undefined, options: DiffOptions): Output {
	if (id === undefined) throw new KitError("usage", "Which module? For example: kitout diff copywriting");
	const locked = readLock(place)?.modules[id];
	if (!locked) throw new KitError("not-installed", `${id} isn't recorded in ${place.root}.`);
	const target = loadRelease(options.to ?? newestRelease(running.version), running);
	if (target.version < locked.reviewed) {
		throw new KitError(
			"usage",
			`Release ${target.version} is older than ${locked.reviewed}, already reviewed here.`,
		);
	}
	const base = loadRelease(locked.reviewed, running);
	const before = getModule(base, id);
	const after = target.modules.get(id);
	const stacks = place.scope === "repository" ? detectStacks(place.root) : [];
	const { changes, quiet } = sortChanges(locked, compareModules(before, after), stacks);
	const known = new Set(base.records.map((record) => record.number));
	const records = target.records.filter(
		(record) => !known.has(record.number) && record.changes.some((change) => change.module === id),
	);
	const decisions = readDecisions(place, id);
	const files = locked.kind === "copy" && !locked.skipped ? planFiles(place, before, after) : [];
	if (options.apply) applyFiles(place, files);
	const describeOne = (change: Change) => explain(change, before, after, records, decisions, id, stacks);
	return {
		data: {
			module: id,
			from: locked.reviewed,
			to: target.version,
			removedUpstream: after === undefined,
			changes: changes.map((change) => ({ ...change, ...reasons(change, records, decisions, id) })),
			quiet,
			files: files.map(({ path, action, conflicts, upstream }) => ({
				path,
				action,
				conflicts,
				diff: upstream,
			})),
			applied: options.apply ?? false,
		},
		text: [
			`${id}: release ${locked.reviewed} to ${target.version}`,
			...(changes.length === 0 ? ["Nothing to decide."] : changes.map(describeOne)),
			...describeQuiet(quiet),
			...describeFiles(files, options.apply ?? false),
			nextStep(id, target.version, changes, files, options, locked, after),
		].join("\n\n"),
	};
}

function recordsFor(change: Change, records: DecisionRecord[], module: string): DecisionRecord[] {
	return records.filter((record) =>
		record.changes.some((entry) => entry.module === module && (entry.id === change.id || entry.id === "*")),
	);
}

function reasons(
	change: Change,
	records: DecisionRecord[],
	decisions: Map<string, Decision>,
	module: string,
) {
	return {
		kitout: recordsFor(change, records, module).map((record) => ({
			record: record.number,
			title: record.title,
			mayBreakBuilds: record.mayBreakBuilds,
			why: record.fields.get("why"),
			evidence: record.fields.get("evidence"),
			whatToDo: record.fields.get("what to do"),
		})),
		here: decisions.get(change.id)?.text ?? null,
	};
}

function explain(
	change: Change,
	before: KitModule,
	after: KitModule | undefined,
	records: DecisionRecord[],
	decisions: Map<string, Decision>,
	module: string,
	stacks: string[],
): string {
	const { kitout, here } = reasons(change, records, decisions, module);
	const lines = [`=== ${change.id}: ${change.type}`];
	if (before.kind === "adapt" && change.id !== "text") {
		const old = before.checks.find((check) => check.id === change.id);
		const now = after?.checks.find((check) => check.id === change.id);
		if (old) lines.push("Before:", indent(old.body));
		if (now) lines.push("Now:", indent(describeCheck(now, stacks).split("\n").slice(2).join("\n")));
	}
	if (kitout.length === 0)
		lines.push("kitout's reason: no decision record names this change. Treat it with care.");
	for (const reason of kitout) {
		lines.push(
			`kitout's reason (${String(reason.record).padStart(4, "0")}, ${reason.title}):`,
			indent(
				[
					...(reason.mayBreakBuilds ? ["May break builds."] : []),
					`Why: ${reason.why}`,
					`Evidence: ${reason.evidence}`,
					`What to do: ${reason.whatToDo}`,
				].join("\n"),
			),
		);
	}
	lines.push(
		here ? `Recorded here:\n${indent(here)}` : "Recorded here: nothing, this rule is used as shipped.",
	);
	return lines.join("\n");
}

function planFiles(place: Place, before: KitModule, after: KitModule | undefined): FilePlan[] {
	const work = mkdtempSync(join(tmpdir(), "kitout-diff-"));
	try {
		const plans: FilePlan[] = [];
		for (const file of new Set([...before.files.keys(), ...(after?.files.keys() ?? [])])) {
			const base = before.files.get(file);
			const next = after?.files.get(file);
			if (base === next) continue;
			const path = installedPath(before.id, file);
			const local = readText(join(place.root, path));
			const plan = { path, conflicts: 0, upstream: unifiedDiff(base ?? "", next ?? "", work) };
			if (next === undefined) {
				plans.push({
					...plan,
					action: local === base ? "remove" : "keep",
					result: local === base ? undefined : local,
				});
			} else if (local === next) plans.push({ ...plan, action: "current", result: next });
			else if (local === undefined && base !== undefined)
				plans.push({ ...plan, action: "missing", result: next });
			else if (local === undefined || local === base)
				plans.push({ ...plan, action: "replace", result: next });
			else plans.push({ ...plan, ...merge(work, local, base ?? "", next), action: "merge" });
		}
		return plans;
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}

function merge(
	work: string,
	local: string,
	base: string,
	next: string,
): { result: string; conflicts: number } {
	if (/^<{7} /m.test(local)) {
		throw new KitError("conflicts", "Resolve the conflict markers from the last merge first.");
	}
	for (const [name, text] of Object.entries({ local, base, next })) writeFileSync(join(work, name), text);
	const labels = ["-L", "this repository", "-L", "reviewed release", "-L", "new release"];
	const result = run("git", ["merge-file", "-p", ...labels, "local", "base", "next"], { cwd: work });
	if (result.code < 0 || result.code > 127) {
		throw new KitError("merge-failed", "git merge-file could not merge the text.", [result.stderr]);
	}
	return { result: result.stdout, conflicts: result.code };
}

function applyFiles(place: Place, files: FilePlan[]): void {
	for (const file of files) {
		const path = join(place.root, file.path);
		if (file.result === undefined) rmSync(path);
		else if (file.action !== "keep" && file.action !== "current") writeText(path, file.result);
	}
}

const actionText: Record<Action, string> = {
	replace: "not edited here, the new text replaces it",
	merge: "edited here, merged three ways",
	current: "already matches the new text",
	missing: "deleted here, --apply restores it",
	remove: "removed from kitout and not edited here, --apply deletes it",
	keep: "removed from kitout but edited here, so it stays",
};

function describeFiles(files: FilePlan[], applied: boolean): string[] {
	return files.map((file) =>
		[
			`--- ${file.path}: ${actionText[file.action]}${file.conflicts > 0 ? `, ${file.conflicts} conflict(s) to resolve` : ""}${applied ? " (applied)" : ""}`,
			indent(file.upstream),
		].join("\n"),
	);
}

function describeQuiet(quiet: Change[]): string[] {
	const notes = quiet.filter((change) => change.type === "notes");
	const skipped = quiet.filter((change) => change.type !== "notes");
	return [
		...(notes.length > 0
			? [
					`Stack notes changed, worth a mention: ${notes.map((n) => `${n.id} (${n.stacks?.join(", ")})`).join(", ")}`,
				]
			: []),
		...(skipped.length > 0
			? [
					`Changed but skipped here: ${skipped.map((c) => c.id).join(", ")}. Leave them unless Revisit when may now hold.`,
				]
			: []),
	];
}

function nextStep(
	id: string,
	to: number,
	changes: Change[],
	files: FilePlan[],
	options: DiffOptions,
	locked: LockedModule,
	after: KitModule | undefined,
): string {
	const record = `kitout record ${id} --reviewed ${to}`;
	if (after === undefined)
		return `kitout no longer has this module. Keep or delete your copy, then run ${record}.`;
	if (changes.length === 0) return `To mark release ${to} as reviewed, run ${record}.`;
	const local = files.some((file) => file.action === "merge" || file.action === "keep");
	const steps = [
		...(files.length > 0 && !options.apply
			? [`Run kitout diff ${id} --to ${to} --apply to write the files.`]
			: []),
		...(locked.kind === "adapt"
			? ["Adopt, adapt or decline each change, and prove changed checks again."]
			: []),
		...(locked.kind === "adapt" || local ? ["Update the decision file."] : []),
		`Then run ${record}. Rules in this release: ${ruleIds(after).length}.`,
	];
	return steps.join("\n");
}
