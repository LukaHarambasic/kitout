import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { packageRoot } from "../src/catalog.ts";
import { publish, type Sandbox, sandbox } from "./helpers.ts";

const skill = ".agents/skills/copywriting/SKILL.md";
const source = "modules/copywriting/skill/SKILL.md";
const goals = "modules/static-checks/goals.md";
const record =
	(changes: string, extra = "") =>
	() =>
		`# 9001: Sharpen a rule\n\nStatus: accepted\nChanges: ${changes}\n${extra}Why: agents misread the old wording.\nEvidence: repeated correction\nConsidered: removing it.\nWhat to do: take the new text.\n`;

function decideAll(box: Sandbox, skipped: string[] = []): void {
	const ids = [...readFileSync(join(packageRoot, goals), "utf8").matchAll(/^## (.+?)\r?$/gm)].map(
		(match) => match[1] ?? "",
	);
	const entry = (id: string): string =>
		skipped.includes(id)
			? `## ${id}: skipped\nWhy: not now.\nRevisit when: the generator moves.\n`
			: `## ${id}: adapted\nDoes: a tool.\nDiffers: src/ffi is exempt.\nWhy: generated code.\nProof: planted, failed.\n`;
	box.write(".kitout/decisions/static-checks.md", ids.map(entry).join("\n"));
	assert.equal(box.kitout("record", "static-checks").code, 0);
}

function quiet(box: Sandbox): void {
	for (const id of box.json("status").undecided) {
		box.write(`.kitout/decisions/${id}.md`, `## ${id}: skipped\nWhy: test.\nRevisit when: never.\n`);
		assert.equal(box.kitout("record", id).code, 0);
	}
}

test("status is quiet when nothing relevant changed", (t) => {
	const box = sandbox(t);
	box.kitout("add", "copywriting");
	quiet(box);
	assert.equal(box.json("status").relevant, false);
	publish(box, 2, {
		"modules/localization/skill/SKILL.md": (text) => `${text.replace("cents", "euros")}\nMore.\n`,
	});
	const status = box.json("status");
	assert.equal(status.newest, 2);
	assert.equal(status.relevant, false, "localization is skipped here");
});

test("an untouched copy is replaced", (t) => {
	const box = sandbox(t);
	box.kitout("add", "copywriting");
	publish(box, 2, {
		[source]: (text) => text.replace("nobody needs", "no one needs"),
		"decisions/9001-words.md": record("copywriting/words-to-avoid, changed"),
	});
	assert.deepEqual(box.json("status").modules[0].changes, [{ id: "words-to-avoid", type: "changed" }]);
	const shown = box.kitout("diff", "copywriting").out;
	assert.match(shown, /not edited here, the new text replaces it/);
	assert.match(shown, /Why: agents misread the old wording/);
	assert.doesNotMatch(box.read(skill), /no one needs/, "diff alone writes nothing");
	box.kitout("diff", "copywriting", "--apply");
	assert.match(box.read(skill), /no one needs/);
	assert.equal(box.kitout("record", "copywriting", "--reviewed", "2").code, 0);
	assert.equal(box.json("status").modules[0].changes.length, 0);
	assert.equal(JSON.parse(box.read(".kitout/lock.json")).modules.copywriting.reviewed, 2);
});

test("a local edit survives an update, and a real conflict blocks the record", (t) => {
	const box = sandbox(t);
	box.kitout("add", "copywriting");
	box.write(skill, box.read(skill).replace("Capitalise the first word and names only.", "Use title case."));
	box.write(
		".kitout/decisions/copywriting.md",
		"## sentence-case: adapted\nWhy: the brand uses title case.\n",
	);
	box.kitout("record", "copywriting");
	publish(box, 2, { [source]: (text) => text.replace("nobody needs", "no one needs") });
	const merged = box.json("diff", "copywriting", "--apply");
	assert.deepEqual([merged.files[0].action, merged.files[0].conflicts], ["merge", 0]);
	assert.match(box.read(skill), /Use title case/);
	assert.match(box.read(skill), /no one needs/);
	assert.equal(box.kitout("record", "copywriting", "--reviewed", "2").code, 0);
	publish(box, 3, {
		[source]: (text) =>
			text
				.replace("nobody needs", "no one needs")
				.replace("Capitalise the first word and names only.", "Capitalise the first word."),
	});
	const shown = box.kitout("diff", "copywriting", "--apply").out;
	assert.match(shown, /1 conflict/);
	assert.match(shown, /the brand uses title case/, "the recorded reason is shown next to the change");
	assert.match(box.kitout("record", "copywriting", "--reviewed", "3").out, /conflict markers/);
});

test("recording an edit doesn't mark a newer release as reviewed", (t) => {
	const box = sandbox(t);
	box.kitout("add", "copywriting");
	publish(box, 2, { [source]: (text) => text.replace("nobody needs", "no one needs") });
	box.kitout("record", "copywriting");
	assert.equal(box.json("status").modules[0].changes.length, 1);
});

test("a changed goal shows old, new and the local decision; skipped checks and other stacks stay quiet", (t) => {
	const box = sandbox(t);
	box.write("Cargo.toml", "[package]\n");
	decideAll(box, ["duplication"]);
	publish(box, 2, {
		[goals]: (text) =>
			text
				.replace(
					"unused functions, files and dependencies fail the build",
					"unused code of any kind fails the build",
				)
				.replace("a copied block above a small size fails", "any copied block fails")
				.replace("- macOS: Periphery.", "- macOS: Periphery 3.")
				.replace("cargo-deny to ban crates", "cargo-deny to refuse crates"),
		"decisions/9001-dead-code.md": record("static-checks/dead-code, changed", "May break builds: yes\n"),
	});
	const status = box.json("status").modules[0];
	assert.deepEqual(status.changes, [{ id: "dead-code", type: "changed" }]);
	assert.deepEqual(status.quiet, [
		{ id: "architecture", type: "notes", stacks: ["Rust"] },
		{ id: "duplication", type: "changed" },
	]);
	const { out } = box.kitout("diff", "static-checks");
	assert.match(out, /Before:\n {2}Goal: unused functions, files/);
	assert.match(out, /Now:\n {2}Goal: unused code of any kind/);
	assert.match(out, /May break builds/);
	assert.match(out, /Differs: src\/ffi is exempt/);
	assert.match(out, /Changed but skipped here: duplication/);
	assert.doesNotMatch(out, /Periphery 3/);
});

test("a module that kitout removed can be closed", (t) => {
	const box = sandbox(t);
	box.kitout("add", "copywriting", "localization");
	publish(box, 2, { "modules/copywriting/module.json": () => "" });
	spawnSync(process.execPath, [
		"-e",
		`fs.rmSync(${JSON.stringify(join(box.releases, "2/modules/copywriting"))},{recursive:true})`,
	]);
	assert.match(box.kitout("diff", "copywriting").out, /no longer has this module/);
	assert.equal(box.kitout("record", "copywriting", "--reviewed", "2").code, 0);
	assert.ok(!("copywriting" in JSON.parse(box.read(".kitout/lock.json")).modules));
});

/** npm asks this server for the package, like it would ask the real registry. */
const registry = `
const { createServer } = require("node:http");
const { readFileSync } = require("node:fs");
const [tarball, integrity] = process.argv.slice(1);
const server = createServer((request, response) => {
	if (request.url.endsWith(".tgz")) return response.end(readFileSync(tarball));
	if (!request.url.startsWith("/kitout")) { response.statusCode = 404; return response.end("{}"); }
	const dist = { tarball: "http://127.0.0.1:" + server.address().port + "/kitout-2.0.0.tgz", integrity };
	response.setHeader("content-type", "application/json");
	response.end(JSON.stringify({ name: "kitout", "dist-tags": { latest: "2.0.0" }, versions: { "2.0.0": { name: "kitout", version: "2.0.0", dist } } }));
});
server.listen(0, "127.0.0.1", () => console.log(server.address().port));
`;

test("a new release is found and read through npm", { skip: process.platform === "win32" }, async (t) => {
	const box = sandbox(t);
	box.kitout("add", "copywriting");
	const root = publish(box, 2, { [source]: (text) => text.replace("nobody needs", "no one needs") });
	const staging = join(box.home, "pack");
	mkdirSync(staging);
	cpSync(root, join(staging, "package"), { recursive: true });
	writeFileSync(join(staging, "package/package.json"), '{ "name": "kitout", "version": "2.0.0" }');
	const tarball = join(staging, "kitout.tgz");
	assert.equal(spawnSync("tar", ["-czf", tarball, "-C", staging, "package"]).status, 0);
	const integrity = `sha512-${createHash("sha512").update(readFileSync(tarball)).digest("base64")}`;
	const server = spawn(process.execPath, ["-e", registry, tarball, integrity]);
	t.after(() => server.kill());
	const port = await new Promise((resolve) =>
		server.stdout.once("data", (data) => resolve(String(data).trim())),
	);
	delete box.env["KITOUT_RELEASES"];
	box.env["npm_config_registry"] = `http://127.0.0.1:${port}/`;
	const status = box.json("status");
	assert.equal(status.newest, 2, JSON.stringify(status));
	assert.deepEqual(status.modules[0].changes, [{ id: "words-to-avoid", type: "changed" }]);
	assert.ok(existsSync(join(box.home, ".kitout/cache/kitout-2/modules")));
});

test("an unreachable registry is an error, not good news", { skip: process.platform === "win32" }, (t) => {
	const box = sandbox(t);
	box.kitout("add", "copywriting");
	delete box.env["KITOUT_RELEASES"];
	box.env["npm_config_registry"] = "http://127.0.0.1:9/";
	box.env["npm_config_fetch_retries"] = "0";
	const { code, out } = box.kitout("status");
	assert.equal(code, 1);
	assert.match(out, /Could not ask npm/);
});
