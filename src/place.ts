import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { git } from "./util.ts";

/** Where modules are installed: one repository, or the person's own folders. */
export interface Place {
	scope: "repository" | "global";
	/** Paths in the lockfile are relative to this folder. */
	root: string;
	/** Lockfile and recorded decisions. */
	state: string;
}

export function kitoutHome(): string {
	return process.env["KITOUT_HOME"] ?? join(homedir(), ".kitout");
}

export function findPlace(global: boolean, cwd: string = process.cwd()): Place {
	if (global) return { scope: "global", root: homedir(), state: kitoutHome() };
	const top = git(cwd, "rev-parse", "--show-toplevel");
	const root = top.code === 0 ? resolve(top.stdout.trim()) : cwd;
	return { scope: "repository", root, state: join(root, ".kitout") };
}

export const decisionPath = (place: Place, module: string): string =>
	join(place.state, "decisions", `${module}.md`);
