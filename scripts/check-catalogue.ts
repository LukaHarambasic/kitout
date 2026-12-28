/** Checks the shape of every module, and that each copy and adapt module has test cases. */
import { join } from "node:path";
import {
	type Catalog,
	type KitModule,
	loadCatalog,
	packageRoot,
	ruleIds,
	splitRules,
} from "../src/catalog.ts";
import { type EvalCase, loadCases } from "../src/commands/eval.ts";

const maxRules = 15;
const maxWords = 700;

export function checkModule(module: KitModule, cases: EvalCase[]): string[] {
	const problems: string[] = [];
	const ids = ruleIds(module);
	if (module.description === "") problems.push("has no description");
	if (new Set(ids).size !== ids.length) problems.push("uses an ID twice");
	if (ids.length > maxRules) problems.push(`has ${ids.length} rules; ${maxRules} is the limit`);
	if (module.kind === "copy") problems.push(...checkCopy(module));
	if (module.kind === "adapt") problems.push(...checkAdapt(module));
	if (module.kind === "copy" || module.kind === "adapt") {
		const own = cases.filter((entry) => entry.module === module.id);
		if (own.length === 0) problems.push("ships without a test case");
		for (const entry of own) {
			for (const rule of entry.rules) {
				if (!ids.includes(rule)) problems.push(`test case ${entry.id} names the unknown rule ${rule}`);
			}
		}
	}
	return problems.map((problem) => `${module.id} ${problem}`);
}

function checkCopy(module: KitModule): string[] {
	const problems: string[] = [];
	const skill = module.files.get("SKILL.md") ?? "";
	if (!skill.startsWith(`---\nname: ${module.id}\ndescription: `)) {
		problems.push("needs a SKILL.md whose name matches the folder and that has a description");
	}
	for (const [file, text] of module.files) {
		if (text.split(/\s+/).length > maxWords) problems.push(`${file} is longer than ${maxWords} words`);
		if (/^### /m.test(splitRules(text).rest)) problems.push(`${file} has a rule without an ID`);
	}
	return problems;
}

function checkAdapt(module: KitModule): string[] {
	return module.checks.flatMap((check) => {
		const missing = ["Goal", "Why", "Proof", "Skip when"].filter(
			(field) => !new RegExp(`^${field}: \\S`, "m").test(check.body),
		);
		return missing.map((field) => `${check.id} has no ${field}`);
	});
}

export function checkCatalogue(catalog: Catalog, cases: EvalCase[]): string[] {
	const ids = cases.map((entry) => entry.id);
	const twice = ids.filter((id, index) => ids.indexOf(id) !== index);
	return [
		...[...catalog.modules.values()].flatMap((module) => checkModule(module, cases)),
		...twice.map((id) => `test case ${id} exists twice`),
	];
}

if (import.meta.main) {
	const cases = await loadCases(join(packageRoot, "evals"));
	const problems = checkCatalogue(loadCatalog(), cases);
	for (const problem of problems) console.error(problem);
	if (problems.length > 0) process.exit(1);
	console.log(`The catalogue is in order: ${cases.length} test cases.`);
}
