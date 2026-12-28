import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type DecisionRecord, parseRecord } from "./records.ts";
import { KitError, listFiles, parseJson, readText } from "./util.ts";

export type Kind = "copy" | "adapt" | "link" | "run";
type Scope = "repository" | "global" | "either";

export interface Check {
	id: string;
	/** Everything except the stack notes: goal, reason, proof and when to skip. */
	body: string;
	/** Stack label to note, for example "Rust". */
	notes: Map<string, string>;
}

interface LinkedSkill {
	id: string;
	source: string;
	skill: string;
	why: string;
}

export interface KitModule {
	id: string;
	kind: Kind;
	scope: Scope;
	description: string;
	/** Copy: files relative to the skill folder. */
	files: Map<string, string>;
	/** Adapt: checks in order. */
	checks: Check[];
	/** Adapt: text above the first check. */
	intro: string;
	/** Link: skills owned by someone else. */
	links: LinkedSkill[];
	/** Run: the command that does the work. */
	command?: string;
}

export interface Catalog {
	version: number;
	root: string;
	modules: Map<string, KitModule>;
	records: DecisionRecord[];
}

interface Manifest {
	kind: Kind;
	scope: Scope;
	description: string;
	command?: string;
	links?: LinkedSkill[];
}

export const packageRoot: string = fileURLToPath(new URL("..", import.meta.url));

export function loadCatalog(root: string = packageRoot): Catalog {
	const manifest = readText(join(root, "package.json"));
	if (manifest === undefined) throw new KitError("no-catalogue", `${root} holds no kitout release.`);
	const version = releaseNumber(parseJson<{ version: string }>(root, manifest).version);
	const modulesDir = join(root, "modules");
	const modules = new Map<string, KitModule>();
	for (const id of readdirSync(modulesDir).sort()) {
		if (existsSync(join(modulesDir, id, "module.json")))
			modules.set(id, loadModule(join(modulesDir, id), id));
	}
	const recordsDir = join(root, "decisions");
	const records = listFiles(recordsDir)
		.filter((file) => /^\d{4}-.*\.md$/.test(file))
		.map((file) => parseRecord(readText(join(recordsDir, file)) ?? "", file));
	return { version, root, modules, records };
}

/** npm needs 14.0.0; everywhere else a release is just 14. */
export function releaseNumber(npmVersion: string): number {
	const major = Number(npmVersion.split(".")[0]);
	if (!Number.isInteger(major) || major < 1) {
		throw new KitError("bad-version", `"${npmVersion}" is not a kitout version.`);
	}
	return major;
}

function loadModule(dir: string, id: string): KitModule {
	const path = join(dir, "module.json");
	const manifest = parseJson<Manifest>(path, readText(path) ?? "");
	const files = new Map<string, string>();
	for (const file of listFiles(join(dir, "skill"))) files.set(file, readText(join(dir, "skill", file)) ?? "");
	const { intro, checks } = parseChecks(readText(join(dir, "goals.md")) ?? "");
	return {
		id,
		kind: manifest.kind,
		scope: manifest.scope,
		description: manifest.description,
		files,
		checks,
		intro,
		links: manifest.links ?? [],
		...(manifest.command === undefined ? {} : { command: manifest.command }),
	};
}

export function getModule(catalog: Catalog, id: string): KitModule {
	const found = catalog.modules.get(id);
	if (found) return found;
	throw new KitError("unknown-module", `There is no module "${id}" in release ${catalog.version}.`, [
		`Available: ${[...catalog.modules.keys()].join(", ")}`,
	]);
}

export function parseChecks(text: string): { intro: string; checks: Check[] } {
	const [intro = "", ...sections] = text.split(/^## /m);
	const checks = sections.map((section) => {
		const newline = section.indexOf("\n");
		const id = section.slice(0, newline).trim();
		const [body = "", notesText = ""] = section.slice(newline + 1).split(/^Stack notes\s*$/m);
		const notes = new Map<string, string>();
		for (const item of notesText.split(/^- /m).slice(1)) {
			const colon = item.indexOf(":");
			notes.set(
				item.slice(0, colon).trim(),
				item
					.slice(colon + 1)
					.replace(/\s+/g, " ")
					.trim(),
			);
		}
		return { id, body: body.trim(), notes };
	});
	return { intro: intro.trim(), checks };
}

const marker = /^<!-- rule: ([a-z0-9-]+) -->$/;

/**
 * Splits copied text into its rules. A rule starts at its marker comment and ends at the next marker
 * or at a heading of level one or two. Everything outside the rules is the rest.
 */
export function splitRules(text: string): { rules: Map<string, string>; rest: string } {
	const rules = new Map<string, string[]>();
	const rest: string[] = [];
	let current: string[] = rest;
	for (const line of text.split("\n")) {
		const id = marker.exec(line)?.[1];
		if (id !== undefined) {
			current = [];
			rules.set(id, current);
		} else if (/^#{1,2} /.test(line)) current = rest;
		current.push(line);
	}
	return {
		rules: new Map([...rules].map(([id, lines]) => [id, lines.join("\n").trim()])),
		rest: rest
			.join("\n")
			.replace(/\n{3,}/g, "\n\n")
			.trim(),
	};
}

/** The same text without one rule. Used to measure what that rule contributes. */
export function withoutRule(text: string, id: string): string {
	const rule = splitRules(text).rules.get(id);
	return rule === undefined ? text : text.replace(`${rule}\n`, "").replace(/\n{3,}/g, "\n\n");
}

/** Every ID in a module: rules of a copy module or checks of an adapt module. */
export function ruleIds(module: KitModule): string[] {
	if (module.kind === "adapt") return module.checks.map((check) => check.id);
	return [...module.files.values()].flatMap((text) => [...splitRules(text).rules.keys()]);
}

type ChangeType = "added" | "changed" | "notes" | "removed";
export interface Change {
	id: string;
	type: ChangeType;
	/** Notes only: the stacks whose note changed. */
	stacks?: string[];
}

/** The ID used for text that belongs to no rule, such as an introduction. */
export const otherText = "text";

/** What differs between two releases of a module, by rule or check ID. */
export function compareModules(before: KitModule | undefined, after: KitModule | undefined): Change[] {
	const old = contents(before);
	const now = contents(after);
	const changes: Change[] = [];
	for (const id of new Set([...old.keys(), ...now.keys()])) {
		const a = old.get(id);
		const b = now.get(id);
		if (a === undefined) changes.push({ id, type: "added" });
		else if (b === undefined) changes.push({ id, type: "removed" });
		else if (a.body !== b.body) changes.push({ id, type: "changed" });
		else {
			const labels = new Set([...a.notes.keys(), ...b.notes.keys()]);
			const stacks = [...labels].filter((label) => a.notes.get(label) !== b.notes.get(label));
			if (stacks.length > 0) changes.push({ id, type: "notes", stacks });
		}
	}
	return changes;
}

function contents(module: KitModule | undefined): Map<string, { body: string; notes: Map<string, string> }> {
	const result = new Map<string, { body: string; notes: Map<string, string> }>();
	if (!module) return result;
	const other = [module.intro];
	for (const check of module.checks) result.set(check.id, check);
	for (const [file, text] of module.files) {
		const { rules, rest } = splitRules(text);
		for (const [id, body] of rules) result.set(id, { body, notes: new Map() });
		other.push(file, rest);
	}
	for (const link of module.links) result.set(link.id, { body: JSON.stringify(link), notes: new Map() });
	if (module.kind === "run") other.push(module.command ?? "", module.description);
	result.set(otherText, { body: other.join("\n"), notes: new Map() });
	return result;
}
