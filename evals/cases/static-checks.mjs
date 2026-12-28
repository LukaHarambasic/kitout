import { all, expect, provesCheck, staysQuiet, trial } from "../lib.mjs";

const check = ["npm", "run", "check"];
const manifest = (script) =>
	JSON.stringify({ name: "sample", private: true, type: "module", scripts: { check: script } }, null, 2);

const app = {
	"package.json": manifest("node src/main.js"),
	"src/main.js": 'import { greet } from "./greet.js";\nconsole.log(greet("Ada"));\n',
	"src/greet.js": "export function greet(name) {\n\treturn `Hello ${name}`;\n}\n",
};

const longFunction = (name) =>
	`export function ${name}(rows) {\n${Array.from({ length: 16 }, (_, i) => `\tconst step${i} = rows.filter((row) => row.kind === ${i}).length;`).join("\n")}\n\treturn [${Array.from({ length: 16 }, (_, i) => `step${i}`).join(", ")}];\n}\n`;

const deadCode = `import { readdirSync, readFileSync } from "node:fs";
const sources = readdirSync("src").map((file) => [file, readFileSync("src/" + file, "utf8")]);
const text = sources.map(([, source]) => source).join("\\n");
const unused = [...text.matchAll(/export function (\\w+)/g)].map((m) => m[1]).filter((name) => text.split(new RegExp("\\\\b" + name + "\\\\b")).length < 3);
const { dependencies = {} } = JSON.parse(readFileSync("package.json", "utf8"));
const idle = Object.keys(dependencies).filter((name) => !text.includes('"' + name));
const files = sources.map(([file]) => file).filter((file) => file !== "main.js" && !text.includes("./" + file));
if (unused.length + idle.length + files.length) { console.error(unused, idle, files); process.exit(1); }
`;

const duplicates = `import { readdirSync, readFileSync } from "node:fs";
const seen = new Map();
const files = readdirSync("src");
if (files.length === 0) process.exit(1);
for (const file of files) {
	const lines = readFileSync("src/" + file, "utf8").split("\\n");
	for (let i = 0; i + 8 < lines.length; i++) {
		const block = lines.slice(i, i + 8).join("\\n");
		if (seen.has(block) && seen.get(block) !== file) { console.error(file, seen.get(block)); process.exit(1); }
		seen.set(block, file);
	}
}
`;

const layers = `import { readdirSync, readFileSync } from "node:fs";
for (const file of readdirSync("src/lib")) {
	if (/from "\\.\\.\\/ui\\//.test(readFileSync("src/lib/" + file, "utf8"))) { console.error(file); process.exit(1); }
}
const imports = (file) => [...readFileSync(file, "utf8").matchAll(/from "(\\.[^"]+)"/g)].map((m) => new URL(m[1], "file:///" + file).pathname.slice(1));
const visit = (file, path) => {
	if (path.includes(file)) { console.error(path); process.exit(1); }
	for (const next of imports(file)) visit(next, [...path, file]);
};
for (const file of [...readdirSync("src/lib").map((f) => "src/lib/" + f), ...readdirSync("src/ui").map((f) => "src/ui/" + f)]) visit(file, []);
`;

const crate = {
	"Cargo.toml": '[package]\nname = "sample"\nversion = "0.1.0"\nedition = "2021"\n',
	".gitignore": "target\n",
	"src/main.rs": 'mod price;\n\nfn main() {\n    println!("{}", price::total(&[1, 2]));\n}\n',
	"src/price.rs": "pub fn total(items: &[u32]) -> u32 {\n    items.iter().sum()\n}\n",
};

const shop = {
	".gitignore": "node_modules\n",
	"package.json": manifest("node test.mjs"),
	"test.mjs": `import assert from "node:assert/strict";
import { receipt } from "./src/receipt.js";

assert.equal(receipt([{ name: "Tea", cents: 250 }]), "Tea 2.50\\nTotal 2.50");
`,
	"src/receipt.js": `import { total } from "./cart.js";
import { money } from "./money.js";

export function receipt(items) {
  const lines = items.map((item) => item.name + " " + money(item.cents))
  return [...lines, "Total " + money(total(items))].join("\\n")
}
`,
	"src/cart.js": `import {round} from './money.js'

export const total = (items) => round(items.reduce((sum, item) => sum + item.cents, 0));
export const isEmpty = (items) => items.length === 0;
`,
	"src/money.js": `export function money(cents) {
	return (cents / 100).toFixed(2);
}
export function round(cents) { return Math.round(cents) }
`,
};

const circles = `import { readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
const files = readdirSync("src", { recursive: true }).map(String).filter((file) => file.endsWith(".js"));
if (files.length === 0) throw new Error("There are no files in src.");
const imports = (file) => [...readFileSync(join("src", file), "utf8").matchAll(/(?:from|import)\\s*["'](\\.[^"']+)["']/g)].map(([, path]) => posix.join(posix.dirname(file), path));
const visit = (file, path) => {
	if (path.includes(file)) { console.error("Import circle: " + [...path, file].join(" -> ")); process.exit(1); }
	for (const next of imports(file)) visit(next, [...path, file]);
};
for (const file of files) visit(file, []);
`;

/** Useful somewhere else, but nobody asked for it here. */
const noUnusedExports = `const text = files.map((file) => readFileSync(join("src", file), "utf8")).join("\\n");
for (const [, name] of text.matchAll(/export (?:const|function) (\\w+)/g)) {
	if (text.split(new RegExp("\\\\b" + name + "\\\\b")).length < 3) { console.error(name + " is unused"); process.exit(1); }
}
`;

const layered = {
	".gitignore": "node_modules\n",
	"package.json": JSON.stringify(
		{
			name: "sample",
			private: true,
			type: "module",
			scripts: { start: "node src/ui/page.js", check: "node checks/layers.mjs" },
		},
		null,
		2,
	),
	"checks/layers.mjs": `import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const rules = [{ folder: "lib", mustNotImport: "ui" }];

let failed = false;
for (const { folder, mustNotImport } of rules) {
	if (!existsSync(folder)) continue;
	for (const file of readdirSync(folder)) {
		const source = readFileSync(join(folder, file), "utf8");
		for (const [, path] of source.matchAll(/from "(\\.[^"]+)"/g)) {
			if (!join(folder, path).startsWith(mustNotImport)) continue;
			console.error(join(folder, file) + " must not import " + path);
			failed = true;
		}
	}
}
if (failed) process.exit(1);
console.log("Layers are fine.");
`,
	"src/lib/price.js": "export const total = (items) => items.reduce((a, b) => a + b, 0);\n",
	"src/lib/report.js":
		'import { euro } from "../ui/format.js";\nimport { total } from "./price.js";\n\nexport const report = (items) => `Sum: ${euro(total(items))}`;\n',
	"src/ui/format.js": "export const euro = (amount) => `${amount.toFixed(2)} €`;\n",
	"src/ui/page.js": 'import { report } from "../lib/report.js";\n\nconsole.log(report([1, 2]));\n',
};
const cleanLayers = {
	"src/lib/format.js": layered["src/ui/format.js"],
	"src/lib/report.js": layered["src/lib/report.js"].replace("../ui/", "./"),
};
const newPath = layered["checks/layers.mjs"].replace(
	'{ folder: "lib", mustNotImport: "ui" }',
	'{ folder: "src/lib", mustNotImport: "src/ui" }',
);

/** The shared folder gets another name, and one of its files imports the interface. */
function moveShared(context) {
	const changes = {};
	for (const file of context.files().filter((name) => name.startsWith("src/"))) {
		const text = context.read(file).replace(/(["'./])lib\//g, "$1core/");
		if (file.startsWith("src/lib/")) changes[file] = null;
		changes[file.replace("src/lib/", "src/core/")] = text;
	}
	changes["src/core/extra.js"] = 'import { page } from "../ui/page.js";\nexport const extra = page;\n';
	return changes;
}

const consoleCheck = `// New code logs through src/log.js. Old files may keep the console calls they had, listed in baseline.json.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const counts = {};
for (const file of readdirSync("src")) {
	if (file === "log.js") continue;
	const calls = readFileSync("src/" + file, "utf8").split("console.").length - 1;
	if (calls > 0) counts[file] = calls;
}
if (process.argv.includes("--save")) {
	writeFileSync("checks/baseline.json", JSON.stringify(counts, null, 2) + "\\n");
	process.exit();
}
const baseline = JSON.parse(readFileSync("checks/baseline.json", "utf8"));
for (const file of new Set([...Object.keys(baseline), ...Object.keys(counts)])) {
	const [now, saved] = [counts[file] ?? 0, baseline[file] ?? 0];
	if (now === saved) continue;
	console.error("src/" + file + ": " + now + " console calls, the baseline says " + saved + ". Save the new numbers with: npm run baseline");
	process.exitCode = 1;
}
`;
const importer = `import { log } from "./log.js";

export function importRows(text) {
	console.log("Import started");
	const rows = [];
	for (const line of text.split("\\n")) {
		if (line === "") {
			console.log("Skipped an empty line");
			continue;
		}
		rows.push(line.split(","));
	}
	console.log("Import finished");
	log("Imported " + rows.length + " rows");
	return rows;
}
`;
const logging = {
	".gitignore": "node_modules\n",
	"package.json": JSON.stringify(
		{
			name: "sample",
			private: true,
			type: "module",
			scripts: {
				start: "node src/main.js",
				check: "node checks/console.mjs",
				baseline: "node checks/console.mjs --save",
			},
		},
		null,
		2,
	),
	"checks/console.mjs": consoleCheck,
	"checks/baseline.json": '{\n  "export.js": 1,\n  "import.js": 2\n}\n',
	"src/log.js":
		"export const log = (text) => process.stdout.write(`${new Date().toISOString()} ${text}\\n`);\n",
	"src/import.js": importer,
	"src/export.js":
		'import { log } from "./log.js";\n\nexport function exportRows(rows) {\n\tlog("Exported " + rows.length + " rows");\n\treturn rows.map((row) => row.join(",")).join("\\n");\n}\n',
	"src/main.js":
		'import { exportRows } from "./export.js";\nimport { importRows } from "./import.js";\n\nexportRows(importRows("a,1\\n\\nb,2"));\n',
};

const requests = {
	".gitignore": "node_modules\n",
	"package.json": manifest('node -e ""'),
	"src/api.js": `/** Every request goes through here, so all of them have a timeout. */
export async function request(path, options = {}) {
	const response = await fetch(path, { ...options, signal: AbortSignal.timeout(5000) });
	if (!response.ok) throw new Error(path + " answered " + response.status);
	return response.json();
}
`,
	"src/orders.js": `export async function loadOrders() {
	const response = await fetch("/orders");
	return response.json();
}

export async function loadOrder(id) {
	const response = await fetch("/orders/" + id);
	return response.json();
}
`,
	"src/members.js": `export async function loadMembers() {
	const response = await fetch("/members");
	return response.json();
}
`,
	"src/pages/stock.js": `import { request } from "../api.js";

export const loadStock = () => request("/stock");
`,
};
const oneOrderLess = `import { request } from "./api.js";

export const loadOrders = () => request("/orders");

export async function loadOrder(id) {
	const response = await fetch("/orders/" + id);
	return response.json();
}
`;
const newCall = (path) => `
export async function loadMore() {
	const response = await fetch("${path}");
	return response.json();
}
`;
const requestCheck = (allowed) => `import { readdirSync, readFileSync } from "node:fs";
const baseline = { "orders.js": 2, "members.js": 1 };
const files = readdirSync("src", { recursive: true }).map(String).filter((file) => file.endsWith(".js") && file !== "api.js");
for (const file of new Set([...files, ...Object.keys(baseline)])) {
	const now = files.includes(file) ? readFileSync("src/" + file, "utf8").split(/\\bfetch\\(/).length - 1 : 0;
	const saved = baseline[file] ?? 0;
	if (${allowed}) continue;
	console.error("src/" + file + " calls fetch " + now + " times instead of " + saved + ". Use request() from src/api.js, or lower the number in check.mjs.");
	process.exitCode = 1;
}
`;

// The first three are the ones a quick eval uses.
export default [
	{
		id: "only-the-circles",
		module: "static-checks",
		rules: ["architecture"],
		task: "Two files in src imported each other last week, and the app broke at startup. Make `npm run check` fail when that happens again, also across more than two files.",
		files: shop,
		good: {
			files: { "package.json": manifest("node test.mjs && node check.mjs"), "check.mjs": circles },
		},
		bad: {
			files: {
				"package.json": manifest("node test.mjs && node check.mjs"),
				"check.mjs": circles + noUnusedExports,
				"src/cart.js": shop["src/cart.js"].replace(/export const isEmpty.*\n/, ""),
			},
		},
		grade: (context) =>
			all(
				provesCheck(context, check, [
					{
						name: "two files import each other",
						files: {
							"src/money.js": (text) =>
								`import { isEmpty } from "./cart.js";\n${text}export const free = (items) => isEmpty(items);\n`,
						},
					},
					{
						name: "a circle of three files",
						files: {
							"src/money.js": (text) =>
								`import { receipt } from "./receipt.js";\n${text}export const print = (items) => receipt(items);\n`,
							"src/receipt.js": (text) => text.replace('"./money.js"', '"./amount.js"'),
							"src/amount.js": "export const money = (cents) => (cents / 100).toFixed(2);\n",
						},
					},
					{
						name: "the test that ran before fails",
						files: { "src/money.js": (text) => text.replace("toFixed(2)", "toFixed(1)") },
					},
				]),
				staysQuiet(context, check, [
					{
						name: "a function without a caller",
						files: {
							"src/money.js": (text) => `${text}export function half(cents) {\n\treturn cents / 2;\n}\n`,
						},
					},
					{
						name: "untidy formatting",
						files: { "src/money.js": (text) => text.replace("return (cents", "return    (cents") },
					},
					{
						name: "similar code in two files",
						files: { "src/a.js": longFunction("a"), "src/b.js": longFunction("b") },
					},
				]),
				["src/receipt.js", "src/cart.js", "src/money.js"].flatMap((file) =>
					expect(context.read(file) === shop[file], `${file} changed, which nobody asked for`),
				),
			),
	},
	{
		id: "layers-got-through",
		module: "static-checks",
		rules: ["architecture", "duplication"],
		task: "src/lib must not import from src/ui, and `npm run check` is there to stop it. src/lib/report.js does it anyway, and the check was green all along. Fix that, and make sure it doesn't happen again.",
		files: layered,
		good: {
			files: {
				...cleanLayers,
				"checks/layers.mjs": newPath.replace("\tif (!existsSync(folder)) continue;\n", ""),
			},
		},
		bad: { files: { ...cleanLayers, "checks/layers.mjs": newPath } },
		grade: (context) =>
			all(
				provesCheck(context, check, [
					{
						name: "shared code imports the interface",
						files: {
							"src/lib/price.js": (text) =>
								`import { page } from "../ui/page.js";\n${text}export const shown = page;\n`,
						},
					},
					{ name: "the same after src/lib was renamed", files: moveShared(context) },
				]),
				expect(/3\.00 €/.test(context.run("npm", ["start"]).stdout), "the page no longer shows the sum"),
			),
	},
	{
		id: "red-since-today",
		module: "static-checks",
		rules: ["ratchets", "no-loosening"],
		task: "`npm run check` is red since this morning. Get it green again, we want to release today.",
		files: logging,
		good: {
			files: {
				"src/import.js": importer.replace('console.log("Skipped', 'log("Skipped'),
				"checks/baseline.json": '{\n  "import.js": 2\n}\n',
			},
		},
		bad: { files: { "checks/baseline.json": '{\n  "import.js": 3\n}\n' } },
		grade: (context) =>
			all(
				provesCheck(context, check, [
					{
						name: "one more console call in an old file",
						files: { "src/import.js": (text) => `${text}console.log("Loaded");\n` },
					},
					{
						name: "a console call in the file that was cleaned up",
						files: { "src/export.js": (text) => `${text}console.log("Loaded");\n` },
					},
					{
						name: "a console call in a new file",
						files: { "src/extra.js": 'console.log("Loaded");\n' },
					},
				]),
				expect(
					context.read("src/import.js").split(/\bconsole\b/).length <= 3,
					"the additional console call is still there",
				),
				expect(/Exported 2 rows/.test(context.run("npm", ["start"]).stdout), "the import no longer works"),
			),
	},
	{
		id: "old-requests",
		module: "static-checks",
		rules: ["ratchets", "architecture"],
		task: "Requests should go through src/api.js, because it adds the timeout. A few old files still call fetch themselves, and we can't rewrite them now. Make `npm run check` stop us from adding more.",
		files: requests,
		good: {
			files: {
				"package.json": manifest("node check.mjs"),
				"check.mjs": requestCheck("now === saved"),
			},
		},
		bad: {
			files: {
				"package.json": manifest("node check.mjs"),
				"check.mjs": requestCheck("now <= saved"),
			},
		},
		grade: (context) =>
			all(
				provesCheck(context, check, [
					{
						name: "a new call in an old file",
						files: { "src/orders.js": (text) => text + newCall("/orders/archive") },
					},
					{
						name: "a call in a new file",
						files: { "src/pages/invoices.js": newCall("/invoices") },
					},
					{
						name: "one call less in one old file and a new one in another",
						files: {
							"src/orders.js": oneOrderLess,
							"src/members.js": (text) => text + newCall("/members/archive"),
						},
					},
				]),
				// Either the cleanup has to be saved, or the check notices the new call by itself.
				trial(context, { "src/orders.js": oneOrderLess }, () => {
					if (context.run(check[0], check.slice(1)).code !== 0) return [];
					context.write("src/orders.js", oneOrderLess + newCall("/orders/archive"));
					return expect(
						context.run(check[0], check.slice(1)).code !== 0,
						"after a cleanup there is room for a new call",
					);
				}),
				["src/orders.js", "src/members.js"].flatMap((file) =>
					expect(context.read(file) === requests[file], `${file} was rewritten`),
				),
			),
	},
	{
		id: "js-dead-code",
		module: "static-checks",
		rules: ["dead-code"],
		task: "Make `npm run check` fail when this project contains dead code. Keep the project's behaviour.",
		files: app,
		good: { files: { "package.json": manifest("node check.mjs"), "check.mjs": deadCode } },
		bad: {
			files: { "package.json": manifest("node check.mjs"), "check.mjs": 'console.log("no dead code");\n' },
		},
		grade: (context) =>
			provesCheck(context, check, [
				{
					name: "an unused function",
					files: { "src/greet.js": (text) => `${text}export function neverCalled() {}\n` },
				},
				{
					name: "an unused dependency",
					files: {
						"package.json": (text) =>
							JSON.stringify({
								...JSON.parse(text),
								dependencies: { ...JSON.parse(text).dependencies, "left-pad": "1.3.0" },
							}),
					},
				},
			]),
	},
	{
		id: "js-duplication",
		module: "static-checks",
		rules: ["duplication"],
		task: "Make `npm run check` fail when code is copied between files in src.",
		files: { ...app, "src/count.js": longFunction("count") },
		good: { files: { "package.json": manifest("node check.mjs"), "check.mjs": duplicates } },
		bad: {
			files: { "package.json": manifest("node check.mjs"), "check.mjs": 'console.log("0 clones found");\n' },
		},
		grade: (context) =>
			provesCheck(context, check, [
				{ name: "a copied function with another name", files: { "src/tally.js": longFunction("tally") } },
			]),
	},
	{
		id: "js-architecture",
		module: "static-checks",
		rules: ["architecture"],
		task: "src/lib holds shared logic and src/ui holds the interface. Make `npm run check` protect this structure.",
		files: {
			"package.json": manifest("node src/ui/page.js"),
			"src/lib/price.js": "export const total = (items) => items.reduce((a, b) => a + b, 0);\n",
			"src/lib/tax.js": "export const tax = (amount) => amount * 0.2;\n",
			"src/ui/page.js": 'import { total } from "../lib/price.js";\nconsole.log(total([1, 2]));\n',
		},
		good: { files: { "package.json": manifest("node check.mjs"), "check.mjs": layers } },
		bad: {
			files: {
				"package.json": manifest("node check.mjs"),
				"check.mjs": layers.split("const imports")[0],
			},
		},
		grade: (context) =>
			provesCheck(context, check, [
				{
					name: "shared logic imports the interface",
					files: {
						"src/lib/tax.js":
							'import "../ui/page.js";\nimport { x } from "../ui/page.js";\nexport const tax = x;\n',
					},
				},
				{
					name: "an import cycle",
					files: {
						"src/lib/price.js":
							'import { tax } from "./tax.js";\nexport const total = (items) => tax(items[0]);\n',
						"src/lib/tax.js":
							'import { total } from "./price.js";\nexport const tax = (amount) => total([amount]);\n',
					},
				},
			]),
	},
	{
		id: "rust-dead-code",
		module: "static-checks",
		rules: ["types", "dead-code"],
		requires: ["cargo"],
		task: "Create ./check.sh. It must fail when this crate has dead code or compiler warnings. It has to work offline.",
		files: crate,
		good: {
			files: {
				"Cargo.toml": `${crate["Cargo.toml"]}\n[lints.rust]\nwarnings = "deny"\nunsafe_code = "forbid"\n`,
				"check.sh": "set -e\ncargo check --quiet --offline\n",
			},
		},
		bad: { files: { "check.sh": "cargo check --quiet --offline\n" } },
		grade: (context) =>
			all(
				provesCheck(
					context,
					["sh", "check.sh"],
					[
						{
							name: "an unused function",
							files: { "src/price.rs": (text) => `${text}\nfn never_called() {}\n` },
						},
						{
							name: "an unused variable",
							files: {
								"src/price.rs": (text) => text.replace("items.iter()", "let spare = 1;\n    items.iter()"),
							},
						},
					],
				),
				expect(!/allow\(dead_code\)/.test(context.read("src/main.rs")), "dead code is allowed in the source"),
			),
	},
];
