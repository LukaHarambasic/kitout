import { lstatSync, mkdirSync, readlinkSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { KitModule } from "./catalog.ts";
import type { Lock } from "./lock.ts";
import type { Place } from "./place.ts";
import { KitError, pathExists, readText, writeText } from "./util.ts";

/** Where a copy module's file lives, relative to the place's root. */
export const installedPath = (module: string, file: string): string => `.agents/skills/${module}/${file}`;

export function readInstalled(place: Place, module: KitModule): Map<string, string | undefined> {
	return new Map(
		[...module.files.keys()].map((file) => [
			file,
			readText(join(place.root, installedPath(module.id, file))),
		]),
	);
}

/** Refuses to replace files that kitout didn't put there. */
export function assertFree(place: Place, module: KitModule): void {
	const taken = [...module.files]
		.map(([file, text]) => ({ path: installedPath(module.id, file), text }))
		.filter(
			({ path, text }) => pathExists(join(place.root, path)) && readText(join(place.root, path)) !== text,
		)
		.map(({ path }) => path);
	const link = join(place.root, ".claude/skills", module.id);
	if (pathExists(link) && !lstatSync(link).isSymbolicLink()) taken.push(relative(place.root, link));
	if (taken.length > 0) {
		throw new KitError("already-there", `${module.id}: these files exist and kitout did not write them.`, [
			...taken,
			"Move your version aside, add the module, then merge what you want to keep and record why.",
		]);
	}
}

/** Claude Code only looks in .claude/skills, so it gets a link to the shared folder. */
export function linkForClaude(place: Place, module: string): void {
	const link = join(place.root, ".claude/skills", module);
	const target = relative(dirname(link), join(place.root, ".agents/skills", module));
	if (pathExists(link)) {
		if (lstatSync(link).isSymbolicLink() && readlinkSync(link) === target) return;
		rmSync(link);
	}
	mkdirSync(dirname(link), { recursive: true });
	symlinkSync(target, link, "dir");
}

const start = "<!-- kitout:start -->";
const end = "<!-- kitout:end -->";

/** Rewrites kitout's marked section in AGENTS.md and leaves everything around it alone. */
export function updateAgentsFile(place: Place, lock: Lock, modules: Map<string, KitModule>): void {
	if (place.scope === "global") return;
	const path = join(place.root, "AGENTS.md");
	const current = readText(path);
	const installed = Object.entries(lock.modules).filter(([, module]) => !module.skipped);
	const skills = installed
		.filter(([, module]) => module.kind === "copy")
		.map(([id]) => `- \`${id}\`: ${modules.get(id)?.description ?? "see its SKILL.md"}`);
	const adapted = installed.filter(([, module]) => module.kind === "adapt").map(([id]) => `\`${id}\``);
	const lines = [
		start,
		"## Repository standards",
		"",
		"Installed with kitout. This repository's own instructions win over anything listed here.",
		...(skills.length > 0
			? ["", "Load the matching skill from `.agents/skills/` before you start:", "", ...skills]
			: []),
		...(adapted.length > 0
			? [
					"",
					`Checks were built from ${adapted.join(", ")}. Before you change or loosen one, read why it looks the way it does in \`.kitout/decisions/\`.`,
				]
			: []),
		end,
	];
	const section = lines.join("\n");
	if (current === undefined) {
		writeText(path, `${section}\n`);
		return;
	}
	const from = current.indexOf(start);
	const to = current.indexOf(end);
	if (from !== -1 && to > from) {
		writeText(path, current.slice(0, from) + section + current.slice(to + end.length));
	} else if (from === -1 && to === -1) {
		writeText(path, `${current.trimEnd()}\n\n${section}\n`);
	} else {
		throw new KitError("broken-section", `AGENTS.md has only one of the two markers ${start} and ${end}.`);
	}
}

/** Claude Code reads CLAUDE.md, not AGENTS.md, unless one imports the other. */
export function claudeHint(place: Place): string | undefined {
	const text = readText(join(place.root, "CLAUDE.md"));
	if (place.scope === "global") return undefined;
	if (text === undefined || /@\.?\/?AGENTS\.md/.test(text) || text.includes(start)) return undefined;
	return "CLAUDE.md doesn't import AGENTS.md, so Claude Code won't see the kitout section. Add a line with @AGENTS.md to it.";
}
