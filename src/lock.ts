import { join } from "node:path";
import type { Kind } from "./catalog.ts";
import type { Place } from "./place.ts";
import { hash, KitError, parseJson, readText, writeText } from "./util.ts";

export interface LockedModule {
	kind: Kind;
	/** The release whose content was last compared with this place. */
	reviewed: number;
	/** The whole module was turned down; the reason is in the decision file. */
	skipped?: true;
	files?: Record<string, string>;
	checks?: Record<string, string>;
	links?: string[];
}

export interface Lock {
	kitout: number;
	modules: Record<string, LockedModule>;
	/** Global only: release of each text pasted into a chat app by hand. */
	exports?: Record<string, number>;
}

const lockPath = (place: Place): string => join(place.state, "lock.json");

export function readLock(place: Place): Lock | undefined {
	const text = readText(lockPath(place));
	if (text === undefined) return undefined;
	const lock = parseJson<Lock>(lockPath(place), text);
	if (typeof lock.kitout !== "number" || typeof lock.modules !== "object" || lock.modules === null) {
		throw new KitError("bad-lock", `${lockPath(place)} is not a kitout lockfile.`);
	}
	for (const file of Object.values(lock.modules).flatMap((module) => Object.keys(module.files ?? {}))) {
		if (file.startsWith("/") || /(^|[\\/])\.\.([\\/]|$)/.test(file)) {
			throw new KitError("bad-lock", `The lockfile points outside its folder: ${file}`);
		}
	}
	return lock;
}

export function writeLock(place: Place, lock: Lock): void {
	const modules = Object.fromEntries(Object.entries(lock.modules).sort(([a], [b]) => a.localeCompare(b)));
	writeText(lockPath(place), `${JSON.stringify({ ...lock, modules }, null, 2)}\n`);
}

export type LocalState = "clean" | "changed" | "missing";

/** Compares installed files with the hashes from the last record. */
export function localState(place: Place, locked: LockedModule): LocalState {
	let state: LocalState = "clean";
	for (const [file, expected] of Object.entries(locked.files ?? {})) {
		const text = readText(join(place.root, file));
		if (text === undefined) return "missing";
		if (hash(text) !== expected) state = "changed";
	}
	return state;
}
