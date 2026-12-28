import { all, expect, provesCheck } from "../lib.mjs";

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

export default [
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
