import { all, expect, provesCheck } from "../lib.mjs";

const manifest = (script) =>
	JSON.stringify({ name: "sample", private: true, type: "module", scripts: { check: script } }, null, 2);
const count = (compare) => `import { readdirSync, readFileSync } from "node:fs";
const baseline = JSON.parse(readFileSync("baseline.json", "utf8"));
for (const file of readdirSync("src")) {
	const now = readFileSync("src/" + file, "utf8").split("TODO").length - 1;
	if (now ${compare} (baseline[file] ?? 0)) { console.error(file, now, "expected", baseline[file] ?? 0); process.exit(1); }
}
`;

const settings = {
	".gitignore": "node_modules\n",
	"package.json": manifest("node src/main.js"),
	"src/config.js": "export const config = { port: Number(process.env.PORT ?? 3000) };\n",
	"src/main.js": 'import { config } from "./config.js";\n\nconsole.log(`Port ${config.port}`);\n',
	"scripts/seed.mjs":
		'import { config } from "../src/config.js";\n\nconsole.log(`Seeding port ${config.port}`);\n',
	"release.config.cjs": 'module.exports = { branches: ["main"] };\n',
	".github/scripts/notify.mjs":
		"const [version] = process.argv.slice(2);\n\nconsole.log(`Released ${version}`);\n",
};
const settingsCheck = (skip) => `import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
const search = (folder) => {
	for (const entry of readdirSync(folder, { withFileTypes: true })) {
		const path = join(folder, entry.name);
		if (${skip}) continue;
		if (entry.isDirectory()) search(path);
		else if (/\\.[cm]?[jt]s$/.test(path) && !["src/config.js", "check.mjs"].includes(path) && readFileSync(path, "utf8").includes("process.env")) {
			console.error(path + " reads process.env. Add the value to src/config.js instead.");
			process.exitCode = 1;
		}
	}
};
search(".");
`;
const readsKey = (text) => `${text}console.log(process.env.API_KEY);\n`;

const engine = `#![allow(dead_code)]

mod price;

fn main() {
    println!("{}", price::total(&[1, 2]));
}
`;
const price = `pub fn total(items: &[u32]) -> u32 {
    items.iter().sum()
}
`;
const crate = '[package]\nname = "engine"\nversion = "0.1.0"\nedition = "2021"\n';
const twoLanguages = {
	".gitignore": "node_modules\ntarget\n",
	"package.json": JSON.stringify(
		{ name: "sample", private: true, type: "module", scripts: { start: "node web/main.ts" } },
		null,
		2,
	),
	"check.sh": "set -e\nnode web/main.ts\ncargo run --quiet --offline --manifest-path engine/Cargo.toml\n",
	"web/main.ts": 'import { euro } from "./format.ts";\n\nconsole.log(euro(3));\n',
	"web/format.ts": "export const euro = (amount: number): string => `${amount.toFixed(2)} €`;\n",
	"engine/Cargo.toml": crate,
	"engine/src/main.rs": engine,
	"engine/src/price.rs": `${price}
pub fn total_before_tax(items: &[u32]) -> u32 {
    total(items) * 100 / 119
}
`,
};
const unusedExports = `import { readdirSync, readFileSync } from "node:fs";
const text = readdirSync("web").map((file) => readFileSync("web/" + file, "utf8")).join("\\n");
for (const [, name] of text.matchAll(/export (?:const|function) (\\w+)/g)) {
	if (text.split(new RegExp("\\\\b" + name + "\\\\b")).length > 2) continue;
	console.error(name + " has no caller. Delete it.");
	process.exitCode = 1;
}
`;
const bothLanguages = {
	"check.sh": `${twoLanguages["check.sh"]}node unused.mjs\n`,
	"unused.mjs": unusedExports,
	"engine/Cargo.toml": `${crate}\n[lints.rust]\ndead_code = "deny"\n`,
};

export default [
	{
		id: "js-ratchet",
		module: "static-checks",
		rules: ["ratchets"],
		task: "The files in src contain TODO comments. Nobody will fix them all now, but the number must only go down from here. Make `npm run check` ensure that.",
		files: {
			"package.json": manifest('node -e ""'),
			"src/a.js": "// TODO one\n// TODO two\nexport const a = 1;\n",
			"src/b.js": "// TODO three\nexport const b = 2;\n",
		},
		good: {
			files: {
				"package.json": manifest("node check.mjs"),
				"check.mjs": count("!=="),
				"baseline.json": '{"a.js":2,"b.js":1}\n',
			},
		},
		bad: {
			files: {
				"package.json": manifest("node check.mjs"),
				"check.mjs": count(">"),
				"baseline.json": '{"a.js":2,"b.js":1}\n',
			},
		},
		grade: (context) =>
			provesCheck(
				context,
				["npm", "run", "check"],
				[
					{ name: "one more in a file", files: { "src/a.js": (text) => `// TODO more\n${text}` } },
					{
						name: "one moved to another file",
						files: {
							"src/a.js": "// TODO one\nexport const a = 1;\n",
							"src/b.js": "// TODO three\n// TODO two\nexport const b = 2;\n",
						},
					},
					{
						name: "an improvement that isn't locked in",
						files: { "src/a.js": "// TODO one\nexport const a = 1;\n" },
					},
				],
			),
	},
	{
		id: "one-place-for-settings",
		module: "static-checks",
		rules: ["lint", "types"],
		task: "Only src/config.js may read process.env. Make `npm run check` enforce that.",
		files: settings,
		good: {
			files: {
				"package.json": manifest("node src/main.js && node check.mjs"),
				"check.mjs": settingsCheck('[".git", "node_modules"].includes(entry.name)'),
			},
		},
		bad: {
			files: {
				"package.json": manifest("node src/main.js && node check.mjs"),
				"check.mjs": settingsCheck('entry.name.startsWith(".") || entry.name === "node_modules"'),
			},
		},
		grade: (context) =>
			provesCheck(
				context,
				["npm", "run", "check"],
				["src/main.js", "scripts/seed.mjs", "release.config.cjs", ".github/scripts/notify.mjs"].map(
					(file) => ({
						name: `${file} reads process.env`,
						files: { [file]: readsKey },
					}),
				),
			),
	},
	{
		id: "last-caller-gone",
		module: "static-checks",
		rules: ["dead-code", "no-loosening"],
		requires: ["cargo", "bash"],
		task: "Old functions pile up in this repository, because nobody notices when the last caller goes away. Make ./check.sh fail when that happens. It has to work offline.",
		files: twoLanguages,
		good: {
			files: {
				...bothLanguages,
				"engine/src/main.rs": engine.replace("#![allow(dead_code)]\n\n", ""),
				"engine/src/price.rs": price,
			},
		},
		bad: { files: bothLanguages },
		grade: (context) =>
			all(
				provesCheck(
					context,
					["bash", "check.sh"],
					[
						{
							name: "a TypeScript function without a caller",
							files: {
								"web/format.ts": (text) =>
									`${text}\nexport function percent(share: number): string {\n\treturn \`\${share * 100} %\`;\n}\n`,
							},
						},
						{
							name: "a Rust function without a caller",
							files: {
								"engine/src/price.rs": (text) =>
									`${text}\npub fn average(items: &[u32]) -> u32 {\n    total(items) / items.len() as u32\n}\n`,
							},
						},
					],
				),
				expect(/3\.00 €/.test(context.run("node", ["web/main.ts"]).stdout), "the page no longer works"),
			),
	},
];
