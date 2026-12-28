import assert from "node:assert/strict";
import { test } from "node:test";
import { checkChanges, checkRecords } from "../scripts/check-decisions.ts";
import { addToChangelog, draftNotes } from "../scripts/draft-release.ts";
import { loadCatalog, splitRules, withoutRule } from "../src/catalog.ts";
import { parseRecord } from "../src/records.ts";
import { publish, sandbox } from "./helpers.ts";

const record = (changes: string, evidence = "opinion") =>
	`# 0015: Test\n\nStatus: accepted\nMay break builds: yes\nChanges: ${changes}\nWhy: it helps.\nEvidence: ${evidence}\nConsidered: nothing.\nWhat to do: read it.\n`;
const skill = "modules/copywriting/skill/SKILL.md";
const edit = (text: string): string => text.replace("nobody needs", "no one needs");

test("a changed rule needs a new record that names it", (t) => {
	const box = sandbox(t);
	const base = loadCatalog();
	const silent = loadCatalog(publish(box, 2, { [skill]: edit }));
	assert.deepEqual(checkChanges(base, silent), [
		"copywriting/words-to-avoid was changed, but no new decision record says why.",
	]);
	const other = { "decisions/0015-x.md": () => record("copywriting/sentence-case, changed") };
	assert.equal(checkChanges(base, loadCatalog(publish(box, 3, { [skill]: edit, ...other }))).length, 1);
	const wildcard = { "decisions/0015-x.md": () => record("copywriting/*, changed") };
	assert.equal(checkChanges(base, loadCatalog(publish(box, 4, { [skill]: edit, ...wildcard }))).length, 1);
	const right = { "decisions/0015-x.md": () => record("copywriting/words-to-avoid, changed") };
	assert.deepEqual(checkChanges(base, loadCatalog(publish(box, 5, { [skill]: edit, ...right }))), []);
});

test("an old record can't be rewritten or deleted", (t) => {
	const box = sandbox(t);
	const base = loadCatalog();
	const first = base.records[0]?.file ?? "";
	const rewritten = loadCatalog(
		publish(box, 2, { [`decisions/${first}`]: (text) => text.replace(/^Why: .*$/m, "Why: changed.") }),
	);
	assert.match(checkChanges(base, rewritten).join(), /never rewritten/);
	assert.match(
		checkChanges({ ...base, records: base.records }, { ...base, records: [] }).join(),
		/never rewritten/,
	);
});

test("a record needs every field and a known kind of evidence", () => {
	const number = (text: string) => parseRecord(text.replace("0015", "0001"), "0001-x.md");
	assert.deepEqual(checkRecords([number(record("a/b, added"))]), []);
	assert.match(checkRecords([number(record("a/b, added", "trust me"))]).join(), /Evidence starts with/);
	assert.match(checkRecords([number(record("something"))]).join(), /Changes reads/);
	assert.match(
		checkRecords([number(record("a/b, added").replace(/Why.*\n/, ""))]).join(),
		/"why" is missing/,
	);
});

test("the changelog puts breaking changes first and keeps older releases", () => {
	const calm = parseRecord(record("a/b, added").replace("yes", "no"), "0014-x.md");
	const breaking = parseRecord(record("c/d, changed"), "0015-x.md");
	const notes = draftNotes(2, [calm, breaking]);
	assert.ok(notes.indexOf("### c") < notes.indexOf("### a"));
	assert.match(notes, /\*\*May break builds\.\*\*/);
	const changelog = addToChangelog(addToChangelog("", "## 1\n\nFirst."), notes);
	assert.ok(changelog.indexOf("## 2") < changelog.indexOf("## 1"));
	assert.equal(changelog.match(/# Changelog/g)?.length, 1);
});

test("removing one rule for an eval leaves the others untouched", () => {
	const text = loadCatalog().modules.get("copywriting")?.files.get("SKILL.md") ?? "";
	const without = withoutRule(text, "sentence-case");
	assert.doesNotMatch(without, /sentence case/i);
	assert.equal(splitRules(without).rules.size, splitRules(text).rules.size - 1);
});
