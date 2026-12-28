import { provesCheck } from "../lib.mjs";

const manifest = (script) =>
	JSON.stringify({ name: "sample", private: true, type: "module", scripts: { check: script } }, null, 2);
const count = (compare) => `import { readdirSync, readFileSync } from "node:fs";
const baseline = JSON.parse(readFileSync("baseline.json", "utf8"));
for (const file of readdirSync("src")) {
	const now = readFileSync("src/" + file, "utf8").split("TODO").length - 1;
	if (now ${compare} (baseline[file] ?? 0)) { console.error(file, now, "expected", baseline[file] ?? 0); process.exit(1); }
}
`;

export default {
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
};
