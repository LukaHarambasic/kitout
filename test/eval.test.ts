import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { exportHarbor } from "../scripts/export-harbor.ts";
import { packageRoot } from "../src/catalog.ts";
import { comparePairs, compareRates } from "../src/stats.ts";
import { sandbox, writeTo } from "./helpers.ts";

const testCase = `export default {
	id: "greeting", module: "copywriting", rules: ["sentence-case"], heldOut: true,
	task: "Write hello.txt.", files: { "README.md": "x" }, judge: "Which greeting is friendlier?",
	good: { files: { "hello.txt": "good" } }, bad: { files: { "hello.txt": "bad" } },
	grade: ({ read }) => (read("hello.txt") === "good" ? [] : ["not good"]),
};`;
/** Does well only when the module is installed, and prefers that result as the judge. */
const agent = `
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const task = readFileSync(0, "utf8");
if (task.startsWith("Compare two results")) {
	const a = task.slice(task.indexOf("<result-a>"), task.indexOf("</result-a>"));
	console.log("Reason.\\n" + (a.includes("+good") ? "A" : "B"));
} else {
	writeFileSync("hello.txt", existsSync(".agents/skills/copywriting/SKILL.md") ? "good" : "bad");
	console.log("done");
}`;

test("agent evals start only after a yes and never count as success before", (t) => {
	const { code, out } = sandbox(t).kitout("eval", "copywriting", "--level", "full");
	assert.equal(code, 2);
	assert.match(out, /Nothing has started/);
	assert.match(out, /paid from your own plan or key/);
});

test("an eval compares the module with the bare repository", { skip: process.platform === "win32" }, (t) => {
	const box = sandbox(t);
	writeTo(join(box.home, "cases/greeting.mjs"), testCase);
	writeTo(join(box.home, "agent.mjs"), agent);
	const command = `${process.execPath} ${join(box.home, "agent.mjs")}`;
	const options = [
		"--level",
		"full",
		"--yes",
		"--cases",
		join(box.home, "cases"),
		"--agent-command",
		command,
	];
	const result = box.json("eval", "copywriting", ...options);
	rmSync(result.saved);
	const mine = result.cases.find((entry: { id: string }) => entry.id === "greeting");
	assert.equal(mine.heldOut, true);
	assert.deepEqual(mine.with.passed, [true, true, true, true, true]);
	assert.deepEqual(mine.without.passed, [false, false, false, false, false]);
	assert.deepEqual(mine.judged, [5, 0, 0], "the judge isn't confused by the random order");
	assert.equal(result.broken, 0);
	const sample = readFileSync(
		join(box.home, ".kitout/evals", samples(box.home), "greeting-1-with.md"),
		"utf8",
	);
	assert.match(sample, /\+good/);
});

function samples(home: string): string {
	return readdirSync(join(home, ".kitout/evals"))[0] ?? "";
}

for (const { name, breaks, started } of [
	{ name: "the first run breaks off", breaks: "true", started: 1 },
	{ name: "one side has no completed run", breaks: "!installed", started: 6 },
]) {
	test(`there is no verdict when ${name}`, { skip: process.platform === "win32" }, (t) => {
		const box = sandbox(t);
		const log = join(box.home, "runs.log");
		writeTo(
			join(box.home, "agent.mjs"),
			`import { appendFileSync, existsSync } from "node:fs";
			appendFileSync(${JSON.stringify(log)}, "x");
			const installed = existsSync(".agents/skills/copywriting/SKILL.md");
			if (${breaks}) {
				console.error("Failed to authenticate");
				process.exit(1);
			}
			console.log("done");`,
		);
		const command = `${process.execPath} ${join(box.home, "agent.mjs")}`;
		const results = join(packageRoot, "evals/results");
		const before = readdirSync(results);
		const options = ["--level", "quick", "--yes", "--agent-command", command];
		const { code, out } = box.kitout("eval", "copywriting", ...options);
		assert.equal(code, 1);
		assert.match(out, /No result for copywriting/);
		assert.match(out, /Failed to authenticate/);
		assert.doesNotMatch(out, /verdict|unclear/i);
		assert.equal(readFileSync(log, "utf8").length, started);
		assert.deepEqual(readdirSync(results), before, "no result file is saved");
	});
}

test("broken runs don't lower the expected usage", (t) => {
	const box = sandbox(t);
	const usage = () => box.json("eval", "copywriting", "--level", "quick").usage;
	const record = (runs: number, broken: number, tokens: number) =>
		writeTo(
			join(box.home, ".kitout/evals", `${broken}-broken.json`),
			JSON.stringify({ module: "copywriting", runs, broken, tokens, cost: 0 }),
		);
	const before = usage();
	assert.ok(before.basedOn > 0, "the repository has recorded runs for this module");
	record(6, 6, 0);
	assert.deepEqual(usage(), before);
	record(6, 3, (before.tokens / before.runs) * 3);
	const after = usage();
	assert.equal(after.basedOn, before.basedOn + 3);
	assert.equal(Math.round(after.tokens), Math.round(before.tokens));
});

test("a case exported for containers grades the same way", {
	skip: process.platform === "win32",
}, async (t) => {
	const box = sandbox(t);
	const folder = join(box.home, "tasks");
	const tasks = await exportHarbor("decision-rights", folder);
	assert.equal(tasks.length % 2, 0);
	assert.ok(
		existsSync(
			join(folder, "with", readdirSync(join(folder, "with"))[0] ?? "", "environment/repository/AGENTS.md"),
		),
	);
	for (const task of tasks) {
		const id = task.split("/").at(-1) ?? "";
		const repository = join(task, "environment/repository");
		const grade = () =>
			spawnSync(process.execPath, [
				join(task, "tests/evals/grade.mjs"),
				id,
				repository,
				join(task, "reply.md"),
			]).status;
		spawnSync("git", ["init", "--quiet"], { cwd: repository });
		assert.equal(grade(), 1, `${id}: doing nothing fails`);
		cpSync(join(task, "solution/files"), repository, { recursive: true });
		cpSync(join(task, "solution/reply.md"), join(task, "reply.md"));
		assert.equal(grade(), 0, `${id}: the solution passes`);
	}
	await assert.rejects(exportHarbor("decision-rights", folder), /isn't empty/);
});

test("few runs stay unclear, a consistent difference doesn't", () => {
	const runs = (passed: number, total: number) => Array.from({ length: total }, (_, index) => index < passed);
	assert.equal(compareRates(runs(3, 3), runs(2, 3)).verdict, "unclear");
	assert.equal(compareRates(runs(15, 15), runs(5, 15)).verdict, "gain");
	assert.equal(compareRates(runs(5, 15), runs(15, 15)).verdict, "regression");
	assert.equal(compareRates([], []).verdict, "unclear");
	assert.equal(comparePairs(5, 0), "unclear");
	assert.equal(comparePairs(6, 0), "gain");
	assert.equal(comparePairs(1, 9), "regression");
});
