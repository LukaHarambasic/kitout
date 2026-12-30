import { join } from "node:path";
import { type Catalog, type Check, getModule, type KitModule } from "../catalog.ts";
import { detectStacks } from "../detect.ts";
import { assertFree, claudeHint, installedPath, linkForClaude, updateAgentsFile } from "../install.ts";
import { type Lock, readLock, writeLock } from "../lock.ts";
import { decisionPath, type Place } from "../place.ts";
import { hash, KitError, type Output, writeText } from "../util.ts";

export interface AddOptions {
	/** A global module goes into this repository on purpose, for example for cloud agents. */
	intoRepository?: boolean;
}

export function add(catalog: Catalog, place: Place, ids: string[], options: AddOptions = {}): Output {
	if (ids.length === 0) throw new KitError("usage", "Which module? Run kitout list to see them.");
	const lock: Lock = readLock(place) ?? { kitout: catalog.version, modules: {} };
	const modules = ids.map((id) => getModule(catalog, id));
	for (const module of modules) checkPlacement(module, place, options);
	const stacks = place.scope === "repository" ? detectStacks(place.root) : [];
	const results = modules.map((module) => {
		if (module.kind === "copy") return installCopy(catalog, place, lock, module);
		if (module.kind === "adapt") return goals(place, module, stacks);
		if (module.kind === "link") return links(place, module);
		return {
			data: { id: module.id, kind: module.kind, command: module.command },
			text: `${module.id} works on the computer, so there is nothing to install. Run: npx kitout ${module.command}`,
		};
	});
	const hint = claudeHint(place);
	return {
		data: { release: catalog.version, place: place.root, stacks, modules: results.map((r) => r.data), hint },
		text: [...results.map((result) => result.text), ...(hint ? [hint] : [])].join("\n\n"),
	};
}

function checkPlacement(module: KitModule, place: Place, options: AddOptions): void {
	if (module.scope === "repository" && place.scope === "global") {
		throw new KitError("wrong-place", `${module.id} belongs in a repository. Run it there without --global.`);
	}
	if (module.scope === "global" && place.scope === "repository" && !options.intoRepository) {
		throw new KitError("wrong-place", `${module.id} is about one person, not this repository.`, [
			`For you: kitout add ${module.id} --global`,
			`For cloud agents working here: kitout add ${module.id} --into-repository (ask first in a shared repository)`,
		]);
	}
}

function installCopy(catalog: Catalog, place: Place, lock: Lock, module: KitModule): Output {
	const locked = lock.modules[module.id];
	if (locked && !locked.skipped) {
		return {
			data: { id: module.id, kind: "copy", state: "already-installed", reviewed: locked.reviewed },
			text: `${module.id} is already installed (release ${locked.reviewed}). For updates run kitout diff ${module.id}.`,
		};
	}
	assertFree(place, module);
	const files: Record<string, string> = {};
	for (const [file, text] of module.files) {
		const path = installedPath(module.id, file);
		writeText(join(place.root, path), text);
		files[path] = hash(text);
	}
	linkForClaude(place, module.id);
	// Untouched text needs no decision, so it's recorded right away.
	lock.modules[module.id] = { kind: "copy", reviewed: catalog.version, files };
	lock.kitout = Math.max(lock.kitout, catalog.version);
	writeLock(place, lock);
	updateAgentsFile(place, lock, catalog.modules);
	const style =
		place.scope === "global"
			? [
					`Your own colours, fonts and sample texts go into ~/.kitout/style/${module.id}.md, which stays private.`,
				]
			: [];
	return {
		data: { id: module.id, kind: "copy", state: "installed", files: Object.keys(files) },
		text: [
			`${module.id}: installed`,
			...Object.keys(files).map((file) => `  ${file}`),
			`Edit what differs here, write the reason per rule to ${decisionPath(place, module.id)}, then run kitout record ${module.id}.`,
			...style,
		].join("\n"),
	};
}

export function describeCheck(check: Check, stacks: string[]): string {
	const notes = [...check.notes].filter(([label]) => label === "Any" || stacks.includes(label));
	return [
		`## ${check.id}`,
		"",
		check.body,
		...(notes.length > 0 ? ["", "Stack notes", ...notes.map(([label, note]) => `- ${label}: ${note}`)] : []),
	].join("\n");
}

function goals(place: Place, module: KitModule, stacks: string[]): Output {
	const path = decisionPath(place, module.id);
	return {
		data: {
			id: module.id,
			kind: "adapt",
			intro: module.intro,
			decisionFile: path,
			checks: module.checks.map((check) => ({
				id: check.id,
				goal: check.body,
				notes: Object.fromEntries([...check.notes].filter(([l]) => l === "Any" || stacks.includes(l))),
			})),
		},
		text: [
			`# ${module.id}: build these checks for ${stacks.join(", ") || "this repository"}`,
			module.intro,
			...module.checks.map((check) => describeCheck(check, stacks)),
			decisionHelp(module, path),
		].join("\n\n"),
	};
}

function decisionHelp(module: KitModule, path: string): string {
	return `# Find out what is missing first

Plant the mistake from each proof before you build anything: kitout probe does it in throwaway copies and shows
which ones get through. Build only those checks. What is already caught counts as adopted.

# Record what you did

Write one entry per check to ${path}:

## <check>: adopted      needs Does, Proof
## <check>: adapted      needs Does, Differs, Why, Proof
## <check>: skipped      needs Why, Revisit when

Proof says which mistake you seeded and what failed. Remove the mistake afterwards. Then run:
kitout record ${module.id}`;
}

function links(place: Place, module: KitModule): Output {
	const flag = place.scope === "global" ? " -g" : "";
	const commands = module.links.map((link) => ({
		id: link.id,
		why: link.why,
		command: `npx skills add ${link.source} --skill ${link.skill}${flag}`,
	}));
	return {
		data: { id: module.id, kind: "link", skills: commands },
		text: [
			`${module.id}: these skills belong to other people. Read each one before you install it.`,
			...commands.map((link) => `  ${link.command}\n    ${link.why}`),
			`Install the ones that fit, then run kitout record ${module.id}. Their updates come from npx skills update.`,
		].join("\n"),
	};
}
