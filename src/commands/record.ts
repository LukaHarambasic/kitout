import { join } from "node:path";
import { type Catalog, getModule, type KitModule } from "../catalog.ts";
import {
	editedRules,
	moduleSkip,
	problemsInChecks,
	problemsInEdits,
	problemsInSkip,
	readDecisions,
} from "../decisions.ts";
import { installedPath, linkForClaude, readInstalled, updateAgentsFile } from "../install.ts";
import { type LockedModule, readLock, writeLock } from "../lock.ts";
import { decisionPath, type Place } from "../place.ts";
import { loadRelease } from "../release.ts";
import { hash, KitError, type Output, readText } from "../util.ts";

export function record(running: Catalog, place: Place, ids: string[], reviewed?: number): Output {
	if (ids.length === 0) throw new KitError("usage", "Which module? For example: kitout record static-checks");
	const lock = readLock(place) ?? { kitout: running.version, modules: {} };
	const done: { id: string; reviewed: number; result: LockedModule }[] = [];
	for (const id of ids) {
		// Without --reviewed the release stays where it was: recording an edit is not reviewing an update.
		const release = reviewed ?? lock.modules[id]?.reviewed ?? running.version;
		const catalog = loadRelease(release, running);
		const module = catalog.modules.get(id);
		if (module === undefined && lock.modules[id] !== undefined && reviewed !== undefined) {
			delete lock.modules[id];
			continue;
		}
		const result = validate(module ?? getModule(catalog, id), place, release);
		lock.modules[id] = result;
		done.push({ id, reviewed: release, result });
	}
	lock.kitout = Math.max(lock.kitout, running.version, ...done.map((entry) => entry.reviewed));
	writeLock(place, lock);
	updateAgentsFile(place, lock, running.modules);
	return {
		data: { recorded: done },
		text: done
			.map(
				(entry) =>
					`${entry.id}: ${entry.result.skipped ? "skip" : "state"} recorded at release ${entry.reviewed}`,
			)
			.join("\n"),
	};
}

function validate(module: KitModule, place: Place, reviewed: number): LockedModule {
	const decisions = readDecisions(place, module.id);
	const refuse = (problems: string[]): never => {
		throw new KitError("no-decision", `${module.id} can't be recorded yet.`, [
			...problems,
			`Decision file: ${decisionPath(place, module.id)}`,
		]);
	};
	const skip = moduleSkip(module.id, decisions);
	if (skip) {
		const problems = problemsInSkip(skip);
		if (problems.length > 0) refuse(problems);
		return { kind: module.kind, reviewed, skipped: true };
	}
	if (module.kind === "run") {
		throw new KitError("usage", `${module.id} installs nothing. Run kitout ${module.command} instead.`);
	}
	if (module.kind === "link") return { kind: "link", reviewed, links: module.links.map((link) => link.id) };
	if (module.kind === "adapt") {
		const problems = problemsInChecks(module.checks, decisions);
		if (problems.length > 0) refuse(problems);
		const checks = Object.fromEntries(module.checks.map(({ id }) => [id, decisions.get(id)?.status ?? ""]));
		return { kind: "adapt", reviewed, checks };
	}
	const installed = readInstalled(place, module);
	const files: Record<string, string> = {};
	const problems: string[] = [];
	for (const file of module.files.keys()) {
		const path = installedPath(module.id, file);
		const text = readText(join(place.root, path));
		if (text === undefined) problems.push(`${path} is missing. Restore it, or record the module as skipped.`);
		else if (/^(<{7}|>{7}) /m.test(text)) problems.push(`${path} still has conflict markers.`);
		else files[path] = hash(text);
	}
	if (problems.length === 0) problems.push(...problemsInEdits(editedRules(module, installed), decisions));
	if (problems.length > 0) refuse(problems);
	linkForClaude(place, module.id);
	return { kind: "copy", reviewed, files };
}
