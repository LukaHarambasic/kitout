import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { packageRoot } from "../src/catalog.ts";

/** The JSON report of any command. A test reads only the fields of the command it ran. */
// biome-ignore lint/suspicious/noExplicitAny: one type per command would repeat what the assertions check
type Report = any;

export interface Sandbox {
	home: string;
	repo: string;
	releases: string;
	env: NodeJS.ProcessEnv;
	write: (file: string, text: string) => void;
	read: (file: string) => string;
	git: (...args: string[]) => string;
	kitout: (...args: string[]) => { code: number; out: string };
	json: (...args: string[]) => Report;
}

/** A throwaway home folder and repository, so no test touches the real ones or the network. */
export function sandbox(t: TestContext): Sandbox {
	const root = mkdtempSync(join(tmpdir(), "kitout-test-"));
	t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
	const home = join(root, "home");
	const repo = join(root, "repo");
	const releases = join(root, "releases");
	for (const folder of [home, repo, releases]) mkdirSync(folder);
	const env: NodeJS.ProcessEnv = {
		PATH: process.env["PATH"],
		SystemRoot: process.env["SystemRoot"],
		TEMP: process.env["TEMP"],
		HOME: home,
		USERPROFILE: home,
		KITOUT_HOME: join(home, ".kitout"),
		KITOUT_RELEASES: releases,
		GIT_CONFIG_GLOBAL: join(home, ".gitconfig"),
		GIT_CONFIG_NOSYSTEM: "1",
	};
	writeFileSync(
		join(home, ".gitconfig"),
		"[user]\n\tname = Test\n\temail = test@example.invalid\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n",
	);
	const git = (...args: string[]): string => {
		const result = spawnSync("git", args, { cwd: repo, env, encoding: "utf8" });
		if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
		return result.stdout.trim();
	};
	git("init", "--quiet");
	const kitout = (...args: string[]) => {
		const result = spawnSync(process.execPath, [join(packageRoot, "src/cli.ts"), ...args], {
			cwd: repo,
			env,
			encoding: "utf8",
		});
		return { code: result.status ?? 1, out: result.stdout + result.stderr };
	};
	return {
		home,
		repo,
		releases,
		env,
		git,
		kitout,
		json: (...args) => JSON.parse(kitout(...args, "--json").out),
		write: (file, text) => writeTo(join(repo, file), text),
		read: (file) => readFileSync(join(repo, file), "utf8"),
	};
}

export function writeTo(path: string, text: string): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, text);
}

/** Publishes a made-up release: the current one plus some edits. */
export function publish(
	box: Sandbox,
	version: number,
	edits: Record<string, (text: string) => string>,
): string {
	const root = join(box.releases, String(version));
	mkdirSync(root);
	for (const part of ["modules", "decisions"])
		cpSync(join(packageRoot, part), join(root, part), { recursive: true });
	writeFileSync(join(root, "package.json"), `{ "version": "${version}.0.0" }`);
	for (const [file, edit] of Object.entries(edits)) {
		const path = join(root, file);
		let text = "";
		try {
			text = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
		} catch {
			// A new file starts empty.
		}
		writeTo(path, edit(text));
	}
	return root;
}

/** Puts a fake program in front of the real ones. It's a Node script. */
export function fakeProgram(box: Sandbox, name: string, script: string): void {
	const folder = join(box.home, "bin");
	mkdirSync(folder, { recursive: true });
	const path = join(folder, name);
	writeFileSync(path, `#!${process.execPath}\n${script}`);
	chmodSync(path, 0o755);
	if (!box.env["PATH"]?.startsWith(folder)) box.env["PATH"] = `${folder}${delimiter}${box.env["PATH"]}`;
}
