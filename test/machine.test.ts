import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { isClearGain } from "../src/commands/tune.ts";
import { isCloudMachine } from "../src/machine.ts";
import { fakeProgram, type Sandbox, sandbox } from "./helpers.ts";

const windows = { skip: process.platform === "win32" && "kitout can't tell there which folders are in use" };

/** A repository on main with a worktree per branch, next to the main folder. */
function repository(box: Sandbox): (branch: string, merged: boolean) => string {
	box.write("a.txt", "a\n");
	box.write(".gitignore", ".env\nnode_modules/\ndist/\nnotes/\n");
	box.git("add", ".");
	box.git("commit", "-qm", "start");
	return (branch, merged) => {
		const path = join(box.home, branch);
		box.git("worktree", "add", "-q", "-b", branch, path);
		writeFileSync(join(path, `${branch}.txt`), "work\n");
		box.git("-C", path, "add", ".");
		box.git("-C", path, "commit", "-qm", branch);
		if (merged) box.git("merge", "-q", "--no-edit", branch);
		return path;
	};
}

interface Item {
	id: string;
	kind: string;
	name: string;
	why: string;
}
const scan = (box: Sandbox, ...args: string[]): { offered: Item[]; kept: Item[] } =>
	box.json("clean", "--here", "--days", "0.000001", ...args);
const about = (items: Item[], kind: string, part: string): Item | undefined =>
	items.find((item) => item.kind === kind && item.name.includes(part));

test("clean offers a merged worktree and keeps everything that could lose work", windows, (t) => {
	const box = sandbox(t);
	const worktree = repository(box);
	const names = ["finished", "untracked", "secret", "notes", "locked"];
	const [finished, untracked, secret, notes, locked] = names.map((name) => worktree(name, true)) as [
		string,
		string,
		string,
		string,
		string,
	];
	const unpushed = worktree("unpushed", false);
	writeFileSync(join(untracked, "idea.txt"), "not saved anywhere\n");
	writeFileSync(join(secret, ".env"), "KEY=1\n");
	box.kitout("list");
	box.git("-C", notes, "status");
	writeFileSync(join(notes, "debug.log"), "");
	box.git("worktree", "lock", locked);
	const { offered, kept } = scan(box);
	assert.ok(about(offered, "worktree", finished));
	const reason = (path: string) => about(kept, "worktree", path)?.why;
	assert.equal(reason(untracked), "uncommitted or untracked files");
	assert.equal(reason(secret), "ignored files that can't be rebuilt");
	assert.equal(reason(notes), "uncommitted or untracked files");
	assert.equal(reason(locked), "locked");
	assert.match(reason(unpushed) ?? "", /1 commit\(s\) exist nowhere else/);
	assert.equal(offered.filter((item) => item.kind === "worktree").length, 1);
	assert.ok(existsSync(finished), "a report deletes nothing");
});

test("clean leaves recent work alone by default", windows, (t) => {
	const box = sandbox(t);
	const path = repository(box)("finished", true);
	const { offered, kept } = box.json("clean", "--here");
	assert.equal(offered.filter((item: Item) => item.kind === "worktree").length, 0);
	assert.equal(about(kept, "worktree", path)?.why, "changed in the last 7 days");
});

test("clean deletes only confirmed items that still look like the report", windows, (t) => {
	const box = sandbox(t);
	const path = repository(box)("finished", true);
	const id = about(scan(box).offered, "worktree", path)?.id ?? "";
	const asked = box.kitout("clean", "--here", "--days", "0.000001", "--delete", id);
	assert.equal(asked.code, 1);
	assert.match(asked.out, /Nothing was deleted/);
	assert.match(asked.out, new RegExp(`${id}: worktree`));
	const remove = ["clean", "--here", "--days", "0.000001", "--confirmed", "--delete"];
	writeFileSync(join(path, "new.txt"), "written after the report\n");
	assert.match(box.kitout(...remove, id).out, /changed since the report/);
	assert.ok(existsSync(join(path, "new.txt")));
	box.git("-C", path, "clean", "-fq");
	assert.equal(box.kitout(...remove, id).code, 0);
	assert.ok(!existsSync(path));
	assert.match(readFileSync(join(box.home, ".kitout/clean-log.jsonl"), "utf8"), /"kind":"worktree"/);
	const branch = about(scan(box).offered, "branch", "finished");
	assert.equal(box.kitout(...remove, branch?.id ?? "").code, 0);
	assert.equal(box.git("branch", "--list", "finished"), "");
});

test("clean recognises a squash merge only at the exact commit", windows, (t) => {
	const box = sandbox(t);
	const path = repository(box)("squashed", false);
	box.git("remote", "add", "origin", "https://github.com/example/project.git");
	const pull = { number: 7, merged_at: "2026-01-01", head: { sha: box.git("rev-parse", "squashed") } };
	fakeProgram(box, "gh", `console.log(${JSON.stringify(JSON.stringify([pull]))})`);
	assert.match(about(scan(box).offered, "worktree", path)?.why ?? "", /pull request 7/);
	writeFileSync(join(path, "later.txt"), "after the merge\n");
	box.git("-C", path, "add", ".");
	box.git("-C", path, "commit", "-qm", "later");
	assert.match(about(scan(box).kept, "worktree", path)?.why ?? "", /exist nowhere else/);
});

test("clean offers ignored build output, but not with a secret inside", windows, (t) => {
	const box = sandbox(t);
	repository(box);
	box.write("node_modules/a/index.js", "1\n");
	box.write("dist/app.js", "1\n");
	box.write("dist/signing.p12", "1\n");
	const { offered, kept } = scan(box);
	const modules = about(offered, "build output", "node_modules");
	assert.ok(modules);
	assert.match(about(kept, "build output", "dist")?.why ?? "", /can't be rebuilt/);
	box.kitout("clean", "--here", "--days", "0.000001", "--confirmed", "--delete", modules.id);
	assert.ok(!existsSync(join(box.repo, "node_modules")));
	assert.ok(existsSync(join(box.repo, "dist/signing.p12")));
});

test("clean does nothing on a cloud machine", (t) => {
	const box = sandbox(t);
	box.env["CODESPACES"] = "true";
	assert.equal(box.json("clean").skipped, true);
	assert.ok(isCloudMachine({ CLAUDE_CODE_REMOTE: "true" }));
	assert.ok(!isCloudMachine({ CI: "false" }));
});

/** A build that is slow unless git's fetch.parallel has the recommended value. */
const build = `if git config fetch.parallel >/dev/null; then exit 0; else sleep 0.4; fi`;
const setting = (box: Sandbox): string =>
	box.git("config", "--local", "--default", "unset", "--get", "fetch.parallel");
const attempt = ["tune", "--try", "git-parallel-fetch", "--runs", "3", "--command"];

test("tune keeps a setting that clearly helps, and undoes it on request", windows, (t) => {
	const box = sandbox(t);
	assert.match(box.kitout("tune").out, /Nothing has been changed/);
	assert.match(box.kitout(...attempt, build).out, /Nothing was changed. Ask your user first/);
	assert.equal(setting(box), "unset");
	assert.equal(box.json(...attempt, build, "--confirmed").kept, true);
	assert.equal(setting(box), "0");
	assert.equal(box.kitout("tune", "--undo", "git-parallel-fetch").code, 0);
	assert.equal(setting(box), "unset");
});

test(
	"tune restores the old value without a clear gain, after a broken build and after a crash",
	windows,
	(t) => {
		const box = sandbox(t);
		box.git("config", "fetch.parallel", "4");
		const slower = `if test "$(git config fetch.parallel)" = 0; then sleep 0.2; fi`;
		assert.equal(box.json(...attempt, slower, "--confirmed").kept, false);
		assert.equal(setting(box), "4");
		const breaks = `test "$(git config fetch.parallel)" = 4`;
		assert.match(box.kitout(...attempt, breaks, "--confirmed").out, /failed, so there is nothing to compare/);
		assert.equal(setting(box), "4");
		box.git("config", "fetch.parallel", "0");
		const root = box.git("rev-parse", "--show-toplevel");
		const pending = { id: "git-parallel-fetch", root, before: "4", value: "0", pending: true };
		writeFileSync(join(box.home, ".kitout/tune.json"), JSON.stringify([pending]));
		box.kitout("tune");
		assert.equal(setting(box), "4");
	},
);

test("tune isn't fooled by a computer that gets faster while it measures", windows, (t) => {
	const box = sandbox(t);
	const count = `n=$(cat n 2>/dev/null || echo 0); echo $((n + 1)) > n; `;
	const result = box.json(...attempt, `${count}sleep 0.$((8 - n))`, "--confirmed");
	assert.equal(result.kept, false, JSON.stringify(result));
	assert.equal(setting(box), "unset");
});

test("a small or overlapping difference isn't a gain", () => {
	assert.ok(isClearGain([100, 101, 102], [80, 81, 82]));
	assert.ok(!isClearGain([100, 101, 102], [97, 98, 99]));
	assert.ok(!isClearGain([100, 150, 102], [80, 81, 101]));
});
