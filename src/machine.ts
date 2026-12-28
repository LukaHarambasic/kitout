import { appendFileSync, type Dirent, lstatSync, mkdirSync, readdirSync, readlinkSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { kitoutHome } from "./place.ts";
import { run } from "./util.ts";

/** Names of folders a build or install recreates. Only counted when git also ignores them. */
export const rebuildable: ReadonlyMap<string, string> = new Map([
	["node_modules", "install the packages again"],
	["target", "compile from scratch"],
	["dist", "build again"],
	["build", "build again"],
	["out", "build again"],
	[".next", "build again"],
	[".nuxt", "build again"],
	[".output", "build again"],
	[".svelte-kit", "build again"],
	[".turbo", "fill the cache again"],
	[".cache", "fill the cache again"],
	[".parcel-cache", "fill the cache again"],
	[".vite", "fill the cache again"],
	[".gradle", "configure Gradle again"],
	[".build", "compile from scratch"],
	["DerivedData", "compile and index again"],
	["coverage", "run the tests again"],
	["__pycache__", "nothing noticeable"],
	[".pytest_cache", "nothing noticeable"],
	[".mypy_cache", "check types from scratch"],
	[".ruff_cache", "nothing noticeable"],
	[".venv", "create the environment again"],
]);

/** Files that can't be rebuilt even if they sit inside a build folder. */
const precious = /^(\.env(\..+)?|.*\.(pem|key|p12|pfx|jks|keystore|sqlite3?|db|mobileprovision))$/i;
/** Folders filled by a package manager or compiler, where such names are ordinary test files. */
const generated = new Set(["node_modules", "target", ".venv", ".build", "DerivedData"]);

export interface FolderFacts {
	bytes: number;
	newest: number;
	precious: string[];
}

/** Size, newest change and irreplaceable files. Symlinks are never followed. */
export function inspectFolder(path: string): FolderFacts {
	const facts: FolderFacts = { bytes: 0, newest: 0, precious: [] };
	const visit = (folder: string, checkNames: boolean): void => {
		let entries: Dirent[];
		try {
			entries = readdirSync(folder, { withFileTypes: true });
		} catch {
			// An unreadable folder can't be judged, so it counts as irreplaceable.
			facts.precious.push(folder);
			return;
		}
		for (const entry of entries) {
			const child = join(folder, entry.name);
			// A nested repository can hold commits that exist nowhere else.
			if (entry.name === ".git") facts.precious.push(child);
			if (entry.isDirectory()) visit(child, checkNames && !generated.has(entry.name));
			else {
				const stats = lstatSync(child, { throwIfNoEntry: false });
				if (!stats) continue;
				facts.bytes += stats.size;
				facts.newest = Math.max(facts.newest, stats.mtimeMs);
				if (checkNames && precious.test(entry.name)) facts.precious.push(child);
			}
		}
	};
	const name = path.split(sep).at(-1) ?? "";
	visit(path, !generated.has(name));
	return facts;
}

export const isSymlink = (path: string): boolean =>
	lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;

/** Working directories of running programs, or undefined where the system won't tell. */
export function openFolders(): string[] | undefined {
	const folders = readOpenFolders();
	// kitout itself runs in a folder, so an empty list means the question failed.
	return folders?.length === 0 ? undefined : folders;
}

function readOpenFolders(): string[] | undefined {
	if (process.platform === "linux") {
		return readdirSync("/proc")
			.filter((name) => /^\d+$/.test(name))
			.flatMap((pid) => {
				try {
					return [readlinkSync(`/proc/${pid}/cwd`)];
				} catch {
					return [];
				}
			});
	}
	const result = run("lsof", ["-a", "-d", "cwd", "-Fn"], { timeout: 30_000 });
	if (result.missing) return undefined;
	return result.stdout
		.split("\n")
		.filter((line) => line.startsWith("n/"))
		.map((line) => line.slice(1));
}

export function isInside(path: string, folder: string): boolean {
	const child = resolve(path);
	const parent = resolve(folder);
	return child === parent || child.startsWith(parent + sep);
}

/** Cloud machines are temporary: cleaning them is pointless and nobody is there to confirm. */
export function isCloudMachine(env: NodeJS.ProcessEnv = process.env): boolean {
	return ["CI", "CODESPACES", "CLAUDE_CODE_REMOTE", "GITPOD_WORKSPACE_ID"].some((name) => {
		const value = env[name];
		return value !== undefined && value !== "" && value !== "false";
	});
}

/** The log stays on the machine: its paths and settings don't belong in a repository. */
export function appendLog(name: string, entry: Record<string, unknown>): void {
	mkdirSync(kitoutHome(), { recursive: true });
	const line = JSON.stringify({ at: new Date().toISOString(), ...entry });
	appendFileSync(join(kitoutHome(), name), `${line}\n`);
}

export function formatBytes(bytes: number): string {
	const units = ["B", "KB", "MB", "GB", "TB"];
	let value = bytes;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit += 1;
	}
	return `${value.toFixed(value < 10 && unit > 0 ? 1 : 0)} ${units[unit]}`;
}
