import assert from "node:assert/strict";
import { existsSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { type Sandbox, sandbox } from "./helpers.ts";

/** Fails if a file under src contains "bad", and says so. Like a real check, it can also fail for other reasons. */
const check = `
import { existsSync, readdirSync, readFileSync } from "node:fs";
if (!existsSync("installed/tool")) throw new Error("dependencies are missing");
for (const file of readdirSync("src")) {
	const text = readFileSync("src/" + file, "utf8");
	if (text.includes("broken syntax")) throw new Error("can't read " + file);
	if (text.includes("bad")) { console.error("bad-word in " + file); process.exitCode = 1; }
}
`;

function repository(t: Parameters<typeof sandbox>[0], probes: object[], command = "node check.mjs"): Sandbox {
	const box = sandbox(t);
	box.env["TMPDIR"] = box.env["TEMP"] = join(box.home, "tmp");
	box.write("../home/tmp/.keep", "");
	box.write("check.mjs", check);
	box.write("src/a.js", "good\n");
	box.write(".gitignore", "installed/\n");
	box.git("add", "--all");
	box.git("commit", "--quiet", "-m", "start");
	box.write("installed/tool", "");
	box.write(".kitout/probes.json", JSON.stringify({ command, probes }));
	return box;
}

const plant = (id: string, edit: object, more: object = {}) => ({
	id,
	mistake: `mistake ${id}`,
	edits: [edit],
	expect: "bad-word",
	...more,
});

const verdicts = (report: { results: { id: string; verdict: string }[] }) =>
	Object.fromEntries(report.results.map(({ id, verdict }) => [id, verdict]));

test("probe tells caught mistakes from missed ones and from unrelated failures", (t) => {
	const box = repository(t, [
		plant("word.append", { file: "src/a.js", append: "bad\n" }),
		plant("word.new-file", { file: "src/b.js", write: "bad\n" }),
		plant("word.replaced", { file: "src/a.js", find: "good", replace: "bad" }),
		plant("elsewhere", { file: "other/c.js", write: "bad\n" }),
		plant("typo", { file: "src/a.js", append: "broken syntax" }),
	]);
	const before = box.git("status", "--porcelain");
	const report = box.json("probe", "--jobs", "2");
	assert.equal(report.results[0].detail, "bad-word in a.js", "the matching line is shown");
	assert.deepEqual(verdicts(report), {
		"word.append": "caught",
		"word.new-file": "caught",
		"word.replaced": "caught",
		elsewhere: "missed",
		typo: "wrong-reason",
	});
	assert.equal(box.kitout("probe").code, 1);
	assert.equal(box.kitout("probe", "word").code, 0, "a group of probes can run alone");
	assert.equal(box.git("status", "--porcelain"), before);
	assert.equal(box.read("src/a.js"), "good\n");
	assert.deepEqual(readdirSync(join(box.home, "tmp")), [".keep"], "no copy is left behind");
});

test("probe tests uncommitted work, and a mistake never reaches the next probe", (t) => {
	const box = repository(t, [
		plant("first", { file: "src/b.js", write: "bad\n" }),
		plant("second", { file: "notes.md", write: "harmless\n" }),
	]);
	assert.deepEqual(verdicts(box.json("probe", "--jobs", "1")), { first: "caught", second: "missed" });
	box.write("src/a.js", "bad\n");
	const report = box.json("probe");
	assert.equal(report.counts.broken, 2);
	assert.match(report.failing[0].detail, /bad-word in a\.js/);
});

test("probe shows the mistake to checks that compare commits", (t) => {
	const box = repository(
		t,
		[plant("commit", { file: "src/b.js", write: "bad\n" })],
		"node check.mjs && git diff --quiet HEAD && git log --oneline",
	);
	assert.deepEqual(verdicts(box.json("probe")), { commit: "caught" });
});

test("probe refuses edits that lead nowhere or out of the copy", (t) => {
	const box = repository(t, [
		plant("up", { file: "../outside.txt", write: "x" }),
		plant("git", { file: ".git/config", append: "x" }),
		plant("link", { file: "link/outside.txt", write: "x" }),
		plant("absent", { file: "src/none.js", append: "x" }),
		plant("no-match", { file: "src/a.js", find: "nothing like it", replace: "x" }),
		plant("ignored", { file: "installed/x", write: "x" }),
	]);
	if (process.platform !== "win32") symlinkSync(box.home, join(box.repo, "link"));
	const report = box.json("probe", ...(process.platform === "win32" ? ["up", "git", "absent"] : []));
	assert.equal(report.counts.broken, report.results.length, JSON.stringify(report.results));
	assert.ok(!existsSync(join(box.home, "outside.txt")));
});

test("probe explains the file it needs and what is wrong with it", (t) => {
	const box = sandbox(t);
	assert.match(box.kitout("probe").out, /"probes": \[/);
	box.write(".kitout/probes.json", JSON.stringify({ probes: [{ id: "a", edits: [{ file: "x" }] }] }));
	const { code, message, details } = box.json("probe").error;
	assert.equal(code, "invalid-probes", message);
	assert.equal(details.length, 4, details.join("\n"));
});
