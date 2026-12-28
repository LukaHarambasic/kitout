/**
 * Drafts the next release from the decision records merged since the last one: raises the version by one
 * and writes the changelog entry. A person reads and approves it. Nothing is published here.
 */
import { join } from "node:path";
import { loadCatalog, packageRoot } from "../src/catalog.ts";
import type { DecisionRecord } from "../src/records.ts";
import { git, parseJson, readText, writeText } from "../src/util.ts";

export function draftNotes(version: number, records: DecisionRecord[]): string {
	// Changes that can fail an existing build come first.
	const sorted = records
		.filter((record) => record.fields.get("status") === "accepted")
		.toSorted((a, b) => Number(b.mayBreakBuilds) - Number(a.mayBreakBuilds) || a.number - b.number);
	const modules = [...new Set(sorted.flatMap((record) => record.changes.map((change) => change.module)))];
	const sections = modules.map((module) => {
		const entries = sorted.flatMap((record) =>
			record.changes
				.filter((change) => change.module === module)
				.map((change) => {
					const subject = change.id === "*" ? "whole module" : `\`${change.id}\``;
					const flag = record.mayBreakBuilds ? " **May break builds.**" : "";
					const number = String(record.number).padStart(4, "0");
					return `- ${subject}, ${change.type}.${flag} ${record.fields.get("why")}\n  What to do: ${record.fields.get("what to do")} (decision ${number})`;
				}),
		);
		return `### ${module}\n\n${entries.join("\n")}`;
	});
	return [`## ${version}`, ...sections].join("\n\n");
}

const title = "# Changelog\n\nReleases count up: 1, 2, 3. On npm, release 14 is 14.0.0.";

export function addToChangelog(changelog: string, notes: string): string {
	const releases = changelog.replace(title, "").trim();
	return `${[title, notes, releases].filter(Boolean).join("\n\n")}\n`;
}

if (import.meta.main) {
	const catalog = loadCatalog();
	const path = join(packageRoot, "CHANGELOG.md");
	const changelog = readText(path) ?? "";
	const first = !/^## \d+$/m.test(changelog);
	const known = new Set([...changelog.matchAll(/\(decision (\d{4})\)/g)].map((match) => Number(match[1])));
	const records = catalog.records.filter((record) => !known.has(record.number));
	if (records.every((record) => record.fields.get("status") !== "accepted")) {
		console.error("No accepted decision since the last release, so there is nothing to release.");
		process.exit(1);
	}
	const version = first ? catalog.version : catalog.version + 1;
	for (const file of ["package.json", "evals/package.json", "package-lock.json"]) {
		const text = readText(join(packageRoot, file)) ?? "{}";
		parseJson(file, text);
		// Only kitout's own two packages carry this version; dependencies stay as they are.
		const updated = text.replace(
			/("name": "kitout(?:-evals)?",\s*"version": ")\d+\.0\.0"/g,
			(_, start: string) => `${start}${version}.0.0"`,
		);
		writeText(join(packageRoot, file), updated);
	}
	writeText(path, addToChangelog(changelog, draftNotes(version, records)));
	console.log(`Drafted release ${version}. Read CHANGELOG.md, then open a pull request.`);
	console.log(git(packageRoot, "status", "--short").stdout);
}
