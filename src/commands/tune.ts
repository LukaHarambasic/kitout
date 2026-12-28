import { existsSync, rmSync } from "node:fs";
import { availableParallelism, homedir, totalmem } from "node:os";
import { join } from "node:path";
import { appendLog, isCloudMachine } from "../machine.ts";
import { kitoutHome } from "../place.ts";
import { git, KitError, type Output, parseJson, readText, run, writeText } from "../util.ts";

export interface TuneOptions {
	attempt?: string;
	undo?: string;
	command?: string;
	runs: number;
	confirmed: boolean;
}

/** A setting tune may change. None of them touches a security feature. */
interface Setting {
	id: string;
	about: string;
	expect: string;
	recommended: string;
	applies: (root: string) => boolean;
	read: (root: string) => string | undefined;
	/** Undefined removes the setting, which restores the program's own default. */
	write: (root: string, value: string | undefined) => void;
}

interface Applied {
	id: string;
	root: string;
	before: string | null;
	value: string;
	/** Still being measured. Left behind only if kitout was killed. */
	pending: boolean;
	beforeMs?: number;
	afterMs?: number;
}

const statePath = (): string => join(kitoutHome(), "tune.json");
const readState = (): Applied[] => parseJson<Applied[]>(statePath(), readText(statePath()) ?? "[]");
const writeState = (state: Applied[]): void => writeText(statePath(), `${JSON.stringify(state, null, 2)}\n`);

function gitSetting(id: string, key: string, recommended: string, about: string, expect: string): Setting {
	return {
		id,
		about,
		expect,
		recommended,
		applies: (root) => git(root, "rev-parse", "--git-dir").code === 0,
		read: (root) => {
			const value = git(root, "config", "--local", "--get", key);
			return value.code === 0 ? value.stdout.trim() : undefined;
		},
		write: (root, value) => {
			const change = value === undefined ? ["--unset", key] : [key, value];
			const result = git(root, "config", "--local", ...change);
			// 5 means the key was already gone.
			if (result.code !== 0 && result.code !== 5) throw new Error(result.stderr.trim());
		},
	};
}

/** One "key=value" line in a user-wide file, leaving every other line alone. */
function lineSetting(
	id: string,
	file: string,
	key: string,
	recommended: string,
	about: string,
	expect: string,
	applies: Setting["applies"],
): Setting {
	const path = join(homedir(), file);
	const matches = (line: string): boolean => line.split("=")[0]?.trim() === key;
	return {
		id,
		about,
		expect,
		recommended,
		applies,
		read: () => {
			const line = (readText(path) ?? "").split("\n").find(matches);
			return line === undefined ? undefined : line.slice(line.indexOf("=") + 1).trim();
		},
		write: (_, value) => {
			const lines = (readText(path) ?? "").split("\n").filter((line) => line !== "" && !matches(line));
			if (value !== undefined) lines.push(`${key}=${value}`);
			if (lines.length === 0) rmSync(path, { force: true });
			else writeText(path, `${lines.join("\n")}\n`);
		},
	};
}

const usesGradle = (root: string): boolean => existsSync(join(root, "gradlew"));
const gradleMemory = `-Xmx${Math.max(2, Math.min(8, Math.floor(totalmem() / 4 / 1024 ** 3)))}g`;
const gradle = ".gradle/gradle.properties";

const settings: Setting[] = [
	gitSetting(
		"git-untracked-cache",
		"core.untrackedCache",
		"true",
		"Git remembers which folders hold untracked files.",
		"faster git status in large repositories",
	),
	gitSetting(
		"git-fsmonitor",
		"core.fsmonitor",
		"true",
		"Git watches the folder instead of reading every file. Works on macOS and Windows.",
		"faster git status in large repositories",
	),
	gitSetting(
		"git-many-files",
		"feature.manyFiles",
		"true",
		"Git uses an index format made for many files.",
		"faster git add and git status",
	),
	gitSetting(
		"git-parallel-fetch",
		"fetch.parallel",
		"0",
		"Git fetches several remotes and submodules at once.",
		"faster git fetch with more than one remote",
	),
	lineSetting(
		"gradle-build-cache",
		gradle,
		"org.gradle.caching",
		"true",
		"Gradle reuses results from earlier builds.",
		"faster builds after switching branches",
		usesGradle,
	),
	lineSetting(
		"gradle-parallel",
		gradle,
		"org.gradle.parallel",
		"true",
		`Gradle builds independent modules at once on ${availableParallelism()} cores.`,
		"faster builds with several modules",
		usesGradle,
	),
	lineSetting(
		"gradle-memory",
		gradle,
		"org.gradle.jvmargs",
		gradleMemory,
		`Gradle may use a quarter of this computer's memory (${gradleMemory}).`,
		"less time spent on garbage collection",
		usesGradle,
	),
];
// The built-in file watcher doesn't exist on Linux.
const available = settings.filter(({ id }) => id !== "git-fsmonitor" || process.platform !== "linux");

export function tune(root: string, options: TuneOptions): Output {
	restoreInterrupted();
	if (options.undo !== undefined) return undo(root, options.undo);
	if (options.attempt === undefined) return report(root);
	const setting = available.find(({ id }) => id === options.attempt);
	if (!setting)
		throw new KitError("usage", `"${options.attempt}" is not a setting. Run kitout tune to see them.`);
	if (options.command === undefined) {
		throw new KitError("usage", "Tuning has to prove itself on a real build.", [
			`kitout tune --try ${setting.id} --command "npm run build"`,
		]);
	}
	if (!options.confirmed) {
		throw new KitError("needs-confirmation", "Nothing was changed. Ask your user first.", [
			`Setting: ${setting.about}`,
			`Now: ${setting.read(root) ?? "not set"}. To try: ${setting.recommended}.`,
			`This runs "${options.command}" ${2 * (options.runs + 1)} times.`,
			"After an explicit yes, run the same command with --confirmed.",
		]);
	}
	return attempt(root, setting, options.command, options.runs);
}

function time(root: string, command: string): number {
	const start = performance.now();
	const result = run(command, [], { cwd: root, timeout: 3_600_000, shell: true });
	if (result.code !== 0) {
		throw new KitError("build-failed", `"${command}" failed, so there is nothing to compare.`, [
			result.stderr.trim().split("\n").slice(-5).join("\n"),
		]);
	}
	return performance.now() - start;
}

const median = (values: number[]): number => {
	const sorted = values.toSorted((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	const upper = sorted[middle] ?? 0;
	return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? 0) + upper) / 2;
};

/** Clear means at least 5% faster and no overlap: the slowest new run beats the fastest old one. */
export function isClearGain(before: number[], after: number[]): boolean {
	return median(after) <= median(before) * 0.95 && Math.max(...after) < Math.min(...before);
}

function attempt(root: string, setting: Setting, command: string, runs: number): Output {
	const previous = setting.read(root);
	if (previous === setting.recommended) {
		throw new KitError("already-set", `${setting.id} already has the value ${previous}.`);
	}
	const before: number[] = [];
	const after: number[] = [];
	const entry: Applied = {
		id: setting.id,
		root,
		before: previous ?? null,
		value: setting.recommended,
		pending: true,
	};
	const others = readState();
	// Written before the change, so a killed run can still be undone next time.
	writeState([...others, entry]);
	let kept = false;
	try {
		// Old and new take turns. Otherwise a computer that gets faster or slower meanwhile fakes a result.
		for (let round = 0; round <= runs; round += 1) {
			setting.write(root, previous);
			const old = time(root, command);
			setting.write(root, setting.recommended);
			const fresh = time(root, command);
			// The first round only warms caches up and isn't counted.
			if (round === 0) continue;
			before.push(old);
			after.push(fresh);
		}
		kept = isClearGain(before, after);
		const facts = {
			setting: setting.id,
			command,
			beforeMs: Math.round(median(before)),
			afterMs: Math.round(median(after)),
			undo: `kitout tune --undo ${setting.id}`,
		};
		appendLog("tune-log.jsonl", { action: kept ? "kept" : "restored", root, ...facts });
		if (kept)
			writeState([...others, { ...entry, pending: false, beforeMs: facts.beforeMs, afterMs: facts.afterMs }]);
		return {
			data: { kept, ...facts },
			text: [
				`${setting.id}: ${facts.beforeMs} ms before, ${facts.afterMs} ms after (median of ${runs}).`,
				kept ? `Kept. To undo: ${facts.undo}` : "No clear gain, so the old value is back.",
			].join("\n"),
		};
	} finally {
		if (!kept) {
			setting.write(root, previous);
			writeState(others);
		}
	}
}

function restoreInterrupted(): void {
	const state = readState();
	const pending = state.filter((entry) => entry.pending);
	if (pending.length === 0) return;
	for (const entry of pending) restore(entry);
	writeState(state.filter((entry) => !entry.pending));
}

function restore(entry: Applied): void {
	const setting = settings.find(({ id }) => id === entry.id);
	// Someone may have changed the value since. Then it's theirs, not ours.
	if (setting && existsSync(entry.root) && setting.read(entry.root) === entry.value) {
		setting.write(entry.root, entry.before ?? undefined);
	}
}

function undo(root: string, id: string): Output {
	const state = readState();
	const entry = state.find(
		(applied) => applied.id === id && (applied.root === root || id.startsWith("gradle")),
	);
	if (!entry) throw new KitError("not-applied", `kitout hasn't changed ${id} here.`);
	restore(entry);
	writeState(state.filter((applied) => applied !== entry));
	appendLog("tune-log.jsonl", { action: "undone", setting: id, root });
	return { data: { undone: id }, text: `${id} is back to ${entry.before ?? "its default"}.` };
}

function report(root: string): Output {
	const applied = new Set(readState().map((entry) => entry.id));
	const found = available
		.filter((setting) => setting.applies(root))
		.map((setting) => {
			const now = setting.read(root);
			return {
				id: setting.id,
				about: setting.about,
				expect: setting.expect,
				now: now ?? null,
				recommended: setting.recommended,
				done: now === setting.recommended,
				byKitout: applied.has(setting.id),
			};
		});
	const cloud = isCloudMachine()
		? [
				"This is a cloud machine: settings vanish with it. Cache the dependencies and shorten the setup script instead.",
				"",
			]
		: [];
	return {
		data: { cloud: cloud.length > 0, settings: found },
		text: [
			...cloud,
			"Nothing has been changed. Expected gains are guesses until they're measured.",
			...found.map(
				(setting) =>
					`  ${setting.id}: ${setting.done ? "already set" : `${setting.now ?? "not set"}, try ${setting.recommended}`}\n    ${setting.about} Expect ${setting.expect}.`,
			),
			"",
			'To try one: kitout tune --try <setting> --command "<your build>"',
		].join("\n"),
	};
}
