import { spawn } from "node:child_process";
import {
	appendFileSync,
	constants,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { Place } from "../place.ts";
import { git, indent, KitError, type Output, parseJson, pathExists, readText } from "../util.ts";

/** One change to one file. Exactly one of write, append, find or delete. */
interface Edit {
	file: string;
	write?: string;
	append?: string;
	find?: string;
	replace?: string;
	delete?: boolean;
}

interface Probe {
	id: string;
	/** What goes wrong, in one line. */
	mistake: string;
	/** Replaces the command of the file, so that a slow suite only runs where it's needed. */
	command?: string;
	edits: Edit[];
	/** Text the failing check has to print. Without it, any unrelated failure would count. */
	expect: string;
}

interface ProbeFile {
	command?: string;
	probes: Probe[];
}

type Verdict = "caught" | "missed" | "wrong-reason" | "broken";

interface Result {
	id: string;
	mistake: string;
	command: string;
	verdict: Verdict;
	/** The matching line, why it's broken, or the end of the output for a failure that has another cause. */
	detail?: string;
}

interface Run {
	code: number;
	output: string;
	problem?: string;
}

export interface ProbeOptions {
	ids: string[];
	jobs?: number;
}

const probesPath = ".kitout/probes.json";
const timeLimit = 600_000;

const example = `{
  "command": "npm run check",
  "probes": [
    {
      "id": "dead-code.unused-function",
      "mistake": "a function nobody calls",
      "edits": [{ "file": "src/dates.ts", "append": "\\nexport function neverUsed() {}\\n" }],
      "expect": "neverUsed"
    }
  ]
}`;

/** Plants each mistake in a throwaway copy of the repository and reports which ones its checks let through. */
export async function probe(place: Place, options: ProbeOptions): Promise<Output> {
	const file = readProbes(place);
	const chosen = file.probes.filter(
		({ id }) =>
			options.ids.length === 0 || options.ids.some((wanted) => id === wanted || id.startsWith(`${wanted}.`)),
	);
	if (chosen.length === 0) throw new KitError("usage", `No probe is called ${options.ids.join(" or ")}.`);
	const planned = chosen.map((entry) => ({ entry, command: entry.command ?? file.command ?? "" }));
	const commands = [...new Set(planned.map(({ command }) => command))];
	const controls = new Map<string, Run>();
	const runs = new Map<string, Run>();
	const jobs = options.jobs ?? Math.max(1, Math.floor(availableParallelism() / 2));
	await inCopies(place.root, jobs, async (inParallel) => {
		// First without a mistake. If that fails, planting something can't show anything.
		await inParallel(commands, async (copy, command) => {
			controls.set(command, await copy.try([], command));
		});
		const usable = planned.filter(({ command }) => controls.get(command)?.code === 0);
		await inParallel(usable, async (copy, { entry, command }) => {
			runs.set(entry.id, await copy.try(entry.edits, command));
		});
	});
	const failing = commands.flatMap((command) => {
		const control = controls.get(command);
		return control === undefined || control.code === 0
			? []
			: [{ command, detail: control.problem ?? tail(control.output) }];
	});
	const results = planned.map(({ entry, command }) =>
		judge(entry, command, controls.get(command), runs.get(entry.id)),
	);
	return report(results, failing);
}

function judge(entry: Probe, command: string, control: Run | undefined, run: Run | undefined): Result {
	const result = (verdict: Verdict, detail?: string): Result => ({
		id: entry.id,
		mistake: entry.mistake,
		command,
		verdict,
		...(detail === undefined ? {} : { detail }),
	});
	if (control === undefined || run === undefined) {
		return result("broken", `"${command}" already fails without the mistake.`);
	}
	if (run.problem !== undefined) return result("broken", run.problem);
	if (control.output.includes(entry.expect)) {
		return result("broken", `"${entry.expect}" also appears without the mistake. Expect something specific.`);
	}
	if (run.code === 0) return result("missed");
	// The matching line shows whether it was the right check, in case expect is too general.
	const line = run.output.split("\n").find((text) => text.includes(entry.expect));
	if (line !== undefined) return result("caught", line.trim().slice(0, 200));
	return run.output.includes(entry.expect) ? result("caught") : result("wrong-reason", tail(run.output));
}

const tail = (output: string): string => output.trim().split("\n").slice(-12).join("\n");

function report(results: Result[], failing: { command: string; detail: string }[]): Output {
	const groups: [Verdict, string][] = [
		["missed", "Got through. Nothing stops these mistakes today"],
		["wrong-reason", "Failed for another reason, so this proves nothing yet"],
		["broken", "Could not be tried"],
		["caught", "Caught. Check that each line below is about the mistake"],
	];
	const counts = Object.fromEntries(
		groups.map(([verdict]) => [verdict, results.filter((result) => result.verdict === verdict).length]),
	);
	const text = groups.flatMap(([verdict, title]) => {
		const members = results.filter((result) => result.verdict === verdict);
		if (members.length === 0) return [];
		const lines = members.map(({ id, mistake, detail }) =>
			[`  ${id}: ${mistake}`, ...(detail === undefined ? [] : [indent(detail, "      ")])].join("\n"),
		);
		return [`${title} (${members.length}):\n${lines.join("\n")}`];
	});
	const summary = `${counts["caught"]} of ${results.length} planted mistakes were caught.`;
	const first = failing.map(
		({ command, detail }) => `"${command}" fails without any mistake. Fix that first:\n${indent(detail)}`,
	);
	return {
		data: { counts, failing, results },
		text: [summary, ...first, ...text].join("\n\n"),
		exitCode: counts["caught"] === results.length ? 0 : 1,
	};
}

function readProbes(place: Place): ProbeFile {
	if (place.scope === "global") throw new KitError("wrong-place", "Probes belong to a repository.");
	const path = join(place.state, "probes.json");
	const text = readText(path);
	if (text === undefined) {
		throw new KitError(
			"no-probes",
			".kitout/probes.json doesn't exist yet. It lists the mistakes to plant:",
			[
				...example.split("\n"),
				"An edit has a file and one of: write, append, find with replace, or delete.",
				"expect is text only this check prints, such as its rule name. A file name alone matches any complaint.",
				"A probe can have its own command. Write a planted key or hidden character with JSON escapes (\\u0061).",
				"Scanners ignore a made-up key in the wrong format. Some providers also put a checksum in it.",
			],
		);
	}
	const file = parseJson<ProbeFile>(path, text);
	const problems = problemsInProbes(file);
	if (problems.length > 0)
		throw new KitError("invalid-probes", ".kitout/probes.json has problems.", problems);
	return file;
}

function problemsInProbes(file: ProbeFile): string[] {
	if (!Array.isArray(file?.probes) || file.probes.length === 0) return ['"probes" needs at least one entry.'];
	const filled = (value: unknown): boolean => typeof value === "string" && value.trim() !== "";
	const seen = new Set<string>();
	return file.probes.flatMap((entry, index) => {
		const name = filled(entry?.id) ? entry.id : `probe ${index + 1}`;
		const problems: string[] = [];
		for (const field of ["id", "mistake", "expect"] as const) {
			if (!filled(entry?.[field])) problems.push(`needs "${field}"`);
		}
		if (seen.has(name)) problems.push("exists twice");
		seen.add(name);
		if (!filled(entry?.command ?? file.command))
			problems.push('needs a "command", here or for the whole file');
		if (!Array.isArray(entry?.edits) || entry.edits.length === 0) problems.push('needs "edits"');
		else if (!entry.edits.every(isEdit)) {
			problems.push(
				"has an edit without a file, or without exactly one of write, append, find/replace, delete",
			);
		}
		return problems.map((problem) => `${name} ${problem}`);
	});
}

function isEdit(edit: Edit): boolean {
	const kinds = [
		typeof edit?.write === "string",
		typeof edit?.append === "string",
		typeof edit?.find === "string" && edit.find !== "" && typeof edit.replace === "string",
		edit?.delete === true,
	];
	return typeof edit?.file === "string" && edit.file !== "" && kinds.filter(Boolean).length === 1;
}

type InParallel = <T>(items: T[], task: (copy: Copy, item: T) => Promise<void>) => Promise<void>;

/** Offers several copies to work in at once. A copy is reset after each task, so it's made only once. */
async function inCopies(
	root: string,
	jobs: number,
	work: (inParallel: InParallel) => Promise<void>,
): Promise<void> {
	const folder = realpathSync(mkdtempSync(join(tmpdir(), "kitout-probe-")));
	const stop = new AbortController();
	const interrupted = () => stop.abort();
	process.once("SIGINT", interrupted);
	process.once("SIGTERM", interrupted);
	const copies: Copy[] = [];
	try {
		await work(async (items, task) => {
			const queue = [...items];
			const worker = async (number: number): Promise<void> => {
				// Same folder name as the original, because some tools print or check it.
				copies[number] ??= new Copy(root, join(folder, String(number), basename(root)), stop.signal);
				const copy = copies[number];
				while (queue.length > 0 && !stop.signal.aborted) await task(copy, queue.shift() as (typeof items)[0]);
			};
			const count = Math.min(jobs, items.length);
			const outcomes = await Promise.allSettled(Array.from({ length: count }, (_, number) => worker(number)));
			if (stop.signal.aborted) throw new KitError("interrupted", "Stopped. The copies are removed.");
			for (const outcome of outcomes) if (outcome.status === "rejected") throw outcome.reason;
		});
	} finally {
		process.off("SIGINT", interrupted);
		process.off("SIGTERM", interrupted);
		rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
	}
}

class Copy {
	readonly #dir: string;
	readonly #start: string;
	readonly #signal: AbortSignal;

	constructor(root: string, dir: string, signal: AbortSignal) {
		this.#dir = dir;
		this.#signal = signal;
		if (git(root, "rev-parse", "--verify", "HEAD").code !== 0) {
			throw new KitError("no-commit", "kitout probe needs a git repository with at least one commit.");
		}
		mkdirSync(dirname(dir), { recursive: true });
		// A clone, not a worktree: nothing that runs in it can touch the original's index or branches.
		must(git(root, "clone", "--quiet", "--no-hardlinks", root, dir));
		must(git(dir, "fetch", "--quiet", "origin", "+refs/remotes/origin/*:refs/remotes/origin/*"));
		must(git(dir, "remote", "set-url", "--push", "origin", "disabled-by-kitout"));
		const changed = names(git(root, "diff", "--name-only", "--no-renames", "-z", "HEAD"));
		const untracked = names(git(root, "ls-files", "-z", "--others", "--exclude-standard"));
		// Dependencies and generated files, so the checks run without installing again.
		const ignored = names(
			git(root, "ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"),
		);
		for (const name of [...changed, ...untracked, ...ignored]) {
			const from = join(root, name);
			const to = join(dir, name);
			rmSync(to, { recursive: true, force: true });
			if (!pathExists(from)) continue;
			cpSync(from, to, {
				recursive: true,
				verbatimSymlinks: true,
				mode: constants.COPYFILE_FICLONE,
				// Other worktrees and nested repositories are whole projects of their own.
				filter: (path) => !existsSync(join(path, ".git")),
			});
		}
		// It quotes every mistake, so a scanner would find them there instead of where they're planted.
		rmSync(join(dir, probesPath), { force: true });
		this.#commit("State under test");
		this.#start = must(git(dir, "rev-parse", "HEAD")).trim();
	}

	/** Commits the mistake, because some checks compare commits and others read the files. */
	async try(edits: Edit[], command: string): Promise<Run> {
		try {
			for (const edit of edits) {
				const problem = this.#apply(edit);
				if (problem !== undefined) return { code: 1, output: "", problem };
			}
			if (edits.length > 0) {
				this.#commit("Planted mistake");
				if (must(git(this.#dir, "diff", "--name-only", this.#start, "HEAD")).trim() === "") {
					return { code: 1, output: "", problem: "The edits change nothing that git tracks." };
				}
			}
			return await this.#run(command);
		} finally {
			must(git(this.#dir, "reset", "--quiet", "--hard", this.#start));
			must(git(this.#dir, "clean", "--quiet", "-fd"));
		}
	}

	#commit(message: string): void {
		must(git(this.#dir, "add", "--all"));
		const identity = ["-c", "user.name=kitout", "-c", "user.email=kitout@example.invalid"];
		const quiet = ["-c", "commit.gpgsign=false", "commit", "--quiet", "--allow-empty", "--no-verify"];
		must(git(this.#dir, ...identity, ...quiet, "-m", message));
	}

	#apply(edit: Edit): string | undefined {
		const path = resolve(this.#dir, edit.file);
		const inside = (target: string): boolean => {
			const from = relative(this.#dir, target);
			return (
				from !== "" && from.split(sep)[0] !== ".." && from.split(sep)[0] !== ".git" && resolve(from) !== from
			);
		};
		if (!inside(path)) return `${edit.file} is outside the repository.`;
		// A link inside the repository can still lead out of it.
		let existing = path;
		while (!pathExists(existing)) existing = dirname(existing);
		const real = existsSync(existing) ? realpathSync(existing) : undefined;
		if (real === undefined || (real !== this.#dir && !inside(real)))
			return `${edit.file} is a link that leads outside.`;
		if (edit.write !== undefined) {
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, edit.write);
			return undefined;
		}
		if (!existsSync(path)) return `${edit.file} doesn't exist.`;
		if (edit.append !== undefined) appendFileSync(path, edit.append);
		else if (edit.delete) rmSync(path, { recursive: true });
		else {
			const text = readFileSync(path, "utf8");
			const at = text.indexOf(edit.find ?? "");
			if (at === -1) return `${edit.file} doesn't contain ${JSON.stringify(edit.find)}.`;
			writeFileSync(
				path,
				text.slice(0, at) + (edit.replace ?? "") + text.slice(at + (edit.find ?? "").length),
			);
		}
		return undefined;
	}

	#run(command: string): Promise<Run> {
		return new Promise((done) => {
			const windows = process.platform === "win32";
			// Its own process group, so that a time limit also ends what the command started.
			const child = spawn(command, {
				cwd: this.#dir,
				shell: true,
				detached: !windows,
				stdio: ["ignore", "pipe", "pipe"],
			});
			let output = "";
			let problem: string | undefined;
			const kill = (reason: string) => {
				problem = reason;
				if (child.pid === undefined) return;
				if (windows) spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
				else {
					try {
						process.kill(-child.pid, "SIGKILL");
					} catch {
						// It ended in the meantime.
					}
				}
			};
			const timer = setTimeout(() => kill("The command took longer than 10 minutes."), timeLimit);
			const aborted = () => kill("Stopped.");
			this.#signal.addEventListener("abort", aborted, { once: true });
			for (const stream of [child.stdout, child.stderr]) {
				stream.setEncoding("utf8");
				stream.on("data", (data: string) => {
					output += data;
				});
			}
			const finish = (code: number) => {
				clearTimeout(timer);
				this.#signal.removeEventListener("abort", aborted);
				done({
					code,
					output: stripVTControlCharacters(output),
					...(problem === undefined ? {} : { problem }),
				});
			};
			child.on("error", (error) => {
				problem = error.message;
				finish(1);
			});
			child.on("close", (code) => finish(code ?? 1));
		});
	}
}

const names = (result: { stdout: string }): string[] => result.stdout.split("\0").filter(Boolean);

function must(result: { code: number; stdout: string; stderr: string }): string {
	if (result.code !== 0) throw new KitError("git", `git failed in the copy: ${result.stderr.trim()}`);
	return result.stdout;
}
