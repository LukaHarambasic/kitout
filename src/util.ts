import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	existsSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";

/** An error the person or agent can act on. Printed without a stack trace. */
export class KitError extends Error {
	readonly code: string;
	readonly details: string[];
	constructor(code: string, message: string, details: string[] = []) {
		super(message);
		this.code = code;
		this.details = details;
	}
}

/** What every command returns: data for --json, text for people. */
export interface Output {
	data: unknown;
	text: string;
	exitCode?: number;
}

export interface RunResult {
	code: number;
	stdout: string;
	stderr: string;
	/** The program could not be started, for example because it isn't installed. */
	missing: boolean;
}

export interface RunOptions {
	cwd?: string;
	input?: string;
	timeout?: number;
	env?: NodeJS.ProcessEnv;
	/** Lets a shell interpret the command. Only for commands the person typed themselves. */
	shell?: boolean;
}

export function run(command: string, args: string[], options: RunOptions = {}): RunResult {
	const result = spawnSync(command, args, {
		encoding: "utf8",
		maxBuffer: 256 * 1024 * 1024,
		// npm is a .cmd file on Windows and only starts through a shell there.
		shell: process.platform === "win32" && command === "npm",
		...options,
	});
	return {
		code: result.status ?? 1,
		stdout: result.stdout ?? "",
		stderr: result.stderr ?? result.error?.message ?? "",
		missing: (result.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT",
	};
}

export function git(cwd: string, ...args: string[]): RunResult {
	return run("git", args, { cwd });
}

/** Line endings are normalised, so a Windows checkout doesn't look like a local edit. */
export function hash(text: string): string {
	return `sha256-${createHash("sha256").update(normalise(text)).digest("hex")}`;
}

function normalise(text: string): string {
	return text.replaceAll("\r\n", "\n");
}

export function readText(path: string): string | undefined {
	return existsSync(path) ? normalise(readFileSync(path, "utf8")) : undefined;
}

export function writeText(path: string, text: string): void {
	mkdirSync(dirname(path), { recursive: true });
	const temporary = `${path}.kitout-${process.pid}`;
	writeFileSync(temporary, text);
	renameSync(temporary, path);
}

export function parseJson<T>(path: string, text: string): T {
	try {
		return JSON.parse(text) as T;
	} catch (error) {
		throw new KitError("invalid-json", `${path} is not valid JSON: ${(error as Error).message}`);
	}
}

/** Every file below a folder, relative and with forward slashes. Symlinks are not followed. */
export function listFiles(root: string): string[] {
	if (!existsSync(root)) return [];
	const found: string[] = [];
	const visit = (dir: string): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) visit(path);
			else if (entry.isFile()) found.push(relative(root, path).split(sep).join("/"));
		}
	};
	visit(root);
	return found.sort();
}

/** Like existsSync, but true for a dangling symlink too. */
export function pathExists(path: string): boolean {
	return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

export function unifiedDiff(before: string, after: string, dir: string): string {
	const a = join(dir, "before");
	const b = join(dir, "after");
	writeFileSync(a, before);
	writeFileSync(b, after);
	const lines = run("git", ["diff", "--no-index", "--no-color", "--no-ext-diff", "before", "after"], {
		cwd: dir,
	}).stdout.split("\n");
	return lines.slice(4).join("\n").trimEnd();
}

export function indent(text: string, by = "  "): string {
	return text
		.split("\n")
		.map((line) => (line === "" ? line : by + line))
		.join("\n");
}

export function table(rows: string[][]): string {
	const widths = (rows[0] ?? []).map((_, column) =>
		Math.max(...rows.map((row) => (row[column] ?? "").length)),
	);
	return rows
		.map((row) =>
			row
				.map((cell, column) => cell.padEnd(widths[column] ?? 0))
				.join("  ")
				.trimEnd(),
		)
		.join("\n");
}
