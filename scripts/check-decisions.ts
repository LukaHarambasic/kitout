/**
 * No rule changes without a reason. Compares the modules with the base branch and fails if a changed rule
 * or check isn't named in a new decision record, or if an old record was rewritten.
 */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Catalog, compareModules, loadCatalog, packageRoot } from "../src/catalog.ts";
import type { DecisionRecord } from "../src/records.ts";
import { git, readText, run } from "../src/util.ts";

const statuses = ["accepted", "rejected"];
const required = ["changes", "why", "evidence", "considered", "what to do"];
const evidence = /^(eval run|repeated correction|opinion)\b/;

export function checkRecords(records: DecisionRecord[]): string[] {
	const numbers = new Set(records.map((record) => record.number));
	return records.flatMap((record, index) => {
		const problems: string[] = [];
		const { fields } = record;
		if (record.number !== index + 1 || !record.file.startsWith(String(record.number).padStart(4, "0"))) {
			problems.push("the number in the title, the file name and the order don't match");
		}
		if (!statuses.includes(fields.get("status") ?? ""))
			problems.push(`Status is one of ${statuses.join(", ")}`);
		for (const field of required) if (!fields.get(field)) problems.push(`"${field}" is missing`);
		if (!evidence.test(fields.get("evidence") ?? "")) {
			problems.push("Evidence starts with eval run, repeated correction or opinion");
		}
		if (record.changes.length !== (fields.get("changes") ?? "").split(";").length) {
			problems.push("Changes reads <module>/<rule>, added|changed|notes|removed; ...");
		}
		const replaces = fields.get("replaces");
		if (replaces !== undefined && !numbers.has(Number(replaces)))
			problems.push(`there is no record ${replaces}`);
		return problems.map((problem) => `${record.file}: ${problem}`);
	});
}

export function checkChanges(base: Catalog | undefined, head: Catalog): string[] {
	const old = new Map(base?.records.map((record) => [record.file, record]));
	const fresh = head.records.filter(
		(record) => !old.has(record.file) && record.fields.get("status") === "accepted",
	);
	const problems: string[] = [];
	for (const record of old.values()) {
		const now = head.records.find((entry) => entry.file === record.file);
		if (now === undefined || JSON.stringify([...now.fields]) !== JSON.stringify([...record.fields])) {
			problems.push(
				`${record.file}: records are never rewritten. Add a new one with "Replaces: ${record.number}".`,
			);
		}
	}
	for (const id of new Set([...(base?.modules.keys() ?? []), ...head.modules.keys()])) {
		const before = base?.modules.get(id);
		const after = head.modules.get(id);
		for (const change of compareModules(before, after)) {
			const covered = fresh.some((record) =>
				record.changes.some(
					(entry) =>
						entry.module === id &&
						entry.type === change.type &&
						// The wildcard only covers whole modules that arrive or leave.
						(entry.id === change.id || (entry.id === "*" && (before === undefined || after === undefined))),
				),
			);
			if (!covered)
				problems.push(`${id}/${change.id} was ${change.type}, but no new decision record says why.`);
		}
	}
	return problems;
}

function loadBase(ref: string): Catalog | undefined {
	if (git(packageRoot, "cat-file", "-e", `${ref}:modules`).code !== 0) return undefined;
	const work = mkdtempSync(join(tmpdir(), "kitout-base-"));
	try {
		const archive = join(work, "base.tar");
		const root = join(work, "base");
		mkdirSync(root);
		const packed = git(packageRoot, "archive", "-o", archive, ref, "modules", "decisions", "package.json");
		if (packed.code !== 0 || run("tar", ["-xf", archive, "-C", root]).code !== 0) {
			throw new Error(`Could not read ${ref}: ${packed.stderr}`);
		}
		return loadCatalog(root);
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}

if (import.meta.main) {
	const wanted = process.env["BASE_REF"] ?? "origin/main";
	const merge = git(packageRoot, "merge-base", wanted, "HEAD");
	if (merge.code !== 0) {
		console.error(`Can't compare with ${wanted}. Fetch it with its history first.`);
		process.exit(1);
	}
	const head = loadCatalog();
	const problems = [...checkRecords(head.records), ...checkChanges(loadBase(merge.stdout.trim()), head)];
	const changelog = readText(join(packageRoot, "CHANGELOG.md")) ?? "";
	if (!changelog.includes(`## ${head.version}\n`))
		problems.push(`CHANGELOG.md has no entry for ${head.version}.`);
	for (const problem of problems) console.error(problem);
	if (problems.length > 0) process.exit(1);
	console.log(`${head.records.length} decision records cover every change.`);
}
