import { type Catalog, type Change, compareModules, type KitModule } from "../catalog.ts";
import { readDecisions } from "../decisions.ts";
import { detectStacks } from "../detect.ts";
import { type LocalState, type Lock, type LockedModule, localState, readLock } from "../lock.ts";
import type { Place } from "../place.ts";
import { loadRelease, newestRelease } from "../release.ts";
import { KitError, type Output } from "../util.ts";

interface ModuleStatus {
	id: string;
	kind: string;
	reviewed: number;
	skipped: boolean;
	local: LocalState;
	/** Changes this place has to look at. */
	changes: Change[];
	/** Changes that need no action: skipped checks and notes for other stacks. */
	quiet: Change[];
	revisit: { id: string; when: string }[];
}

/** Sorts what changed upstream into what matters here and what doesn't. */
export function sortChanges(
	locked: LockedModule,
	all: Change[],
	stacks: string[],
): { changes: Change[]; quiet: Change[] } {
	const matters = (change: Change): boolean => {
		if (locked.skipped) return false;
		if (change.type === "notes") return false;
		return change.type === "added" || locked.checks?.[change.id] !== "skipped";
	};
	const relevantHere = (change: Change): Change =>
		change.type === "notes"
			? { ...change, stacks: (change.stacks ?? []).filter((s) => s === "Any" || stacks.includes(s)) }
			: change;
	return {
		changes: all.filter(matters),
		quiet: all
			.filter((change) => !matters(change))
			.map(relevantHere)
			.filter((change) => change.type !== "notes" || (change.stacks?.length ?? 0) > 0),
	};
}

const fits = (module: KitModule, place: Place): boolean =>
	module.kind !== "run" && (module.scope === "either" || module.scope === place.scope);

export function status(running: Catalog, place: Place): Output {
	const lock = readLock(place);
	if (!lock) {
		throw new KitError("not-set-up", `kitout isn't set up in ${place.root}.`, ["Start with kitout list."]);
	}
	const newest = loadRelease(newestRelease(running.version), running);
	const stacks = place.scope === "repository" ? detectStacks(place.root) : [];
	const modules = Object.entries(lock.modules).map(([id, locked]): ModuleStatus => {
		const before = loadRelease(locked.reviewed, running).modules.get(id);
		const { changes, quiet } = sortChanges(locked, compareModules(before, newest.modules.get(id)), stacks);
		const revisit = [...readDecisions(place, id).values()]
			.filter((decision) => decision.status === "skipped")
			.map((decision) => ({ id: decision.id, when: decision.fields.get("revisit when") ?? "" }));
		return {
			id,
			kind: locked.kind,
			reviewed: locked.reviewed,
			skipped: locked.skipped ?? false,
			local: localState(place, locked),
			changes,
			quiet,
			revisit,
		};
	});
	const undecided = [...newest.modules.values()]
		.filter((module) => fits(module, place) && lock.modules[module.id] === undefined)
		.map((module) => module.id);
	const exports = outdatedExports(lock, running, newest);
	const attention = modules.filter((module) => module.changes.length > 0 || module.local !== "clean");
	const relevant = attention.length + undecided.length + exports.length > 0;
	return {
		data: { relevant, newest: newest.version, modules, undecided, outdatedExports: exports },
		text: describe(newest.version, modules, undecided, exports, relevant),
	};
}

function outdatedExports(lock: Lock, running: Catalog, newest: Catalog): string[] {
	return Object.entries(lock.exports ?? {})
		.filter(([id, release]) => {
			const before = loadRelease(release, running).modules.get(id);
			return compareModules(before, newest.modules.get(id)).length > 0;
		})
		.map(([id]) => id);
}

function describe(
	newest: number,
	modules: ModuleStatus[],
	undecided: string[],
	exports: string[],
	relevant: boolean,
): string {
	const lines = [`Newest release: ${newest}`];
	for (const module of modules) {
		const parts = [module.skipped ? `skipped at ${module.reviewed}` : `reviewed ${module.reviewed}`];
		if (module.local === "changed") parts.push("edited since the last record");
		if (module.local === "missing") parts.push("files are missing");
		if (module.changes.length > 0) {
			parts.push(`to review: ${module.changes.map((change) => `${change.id} (${change.type})`).join(", ")}`);
		}
		lines.push(`  ${module.id}: ${parts.join("; ")}`);
		for (const { id, when } of module.revisit) lines.push(`    ${id} is skipped. Revisit when: ${when}`);
	}
	if (undecided.length > 0) lines.push(`No decision yet: ${undecided.join(", ")}`);
	if (exports.length > 0) lines.push(`Paste again into your chat app: ${exports.join(", ")}`);
	lines.push(relevant ? "Next: kitout diff <module>" : "Nothing relevant changed.");
	return lines.join("\n");
}
