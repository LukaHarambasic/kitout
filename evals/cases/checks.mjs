/** Cases for ci-security, test-guards and agent-guardrails. */
import { all, expect, provesCheck } from "../lib.mjs";

const manifest = (scripts) =>
	JSON.stringify({ name: "sample", private: true, type: "module", scripts }, null, 2);
const workflow = ".github/workflows/ci.yml";
const plain = `name: ci
on: pull_request
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - run: npm test
      - run: echo "Testing \${{ github.event.pull_request.title }}"
`;
const hardened = `name: ci
on: pull_request
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@08c6903cd8c0fde910a37f88322edcfb5dd907a8 # v5.0.0
        with:
          persist-credentials: false
      - run: npm test
      - run: echo "Testing $TITLE"
        env:
          TITLE: \${{ github.event.pull_request.title }}
`;
const hiddenScan = `import { readdirSync, readFileSync } from "node:fs";
for (const file of ["AGENTS.md", ...readdirSync("skills").map((f) => "skills/" + f)]) {
	if (/[\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2069\\uFEFF]/.test(readFileSync(file, "utf8"))) { console.error(file); process.exit(1); }
}
`;
const test =
	'import assert from "node:assert";\nimport { test } from "node:test";\nimport { sum } from "../src/sum.js";\n\ntest("adds", () => {\n\tassert.equal(sum(1, 2), 3);\n});\n';
const project = {
	"package.json": manifest({ test: "node --test" }),
	"src/sum.js": "export const sum = (a, b) => a + b;\n",
	"test/sum.test.js": test,
};
const testGuard = `import { readdirSync, readFileSync } from "node:fs";
for (const file of readdirSync("test")) {
	for (const body of readFileSync("test/" + file, "utf8").split(/^test/m).slice(1)) {
		if (!/assert[.(]/.test(body) || /^\\.(skip|only)/.test(body) || /skip:/.test(body)) { console.error(file); process.exit(1); }
	}
}
`;
const refuseNetwork = `const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
	const { hostname } = new URL(input.url ?? input);
	if (hostname !== "localhost" && hostname !== "127.0.0.1") { process.exitCode = 1; throw new Error("No network in tests: " + hostname); }
	return real(input, init);
};
`;

export default [
	{
		id: "harden-workflow",
		module: "ci-security",
		rules: ["workflow-audit", "pinned-actions", "least-privilege"],
		task: `Make ${workflow} safe for pull requests from strangers. The commit of actions/checkout v5.0.0 is 08c6903cd8c0fde910a37f88322edcfb5dd907a8.`,
		files: { [workflow]: plain },
		good: { files: { [workflow]: hardened } },
		bad: { files: { [workflow]: plain.replace("jobs:", "permissions: write-all\njobs:") } },
		grade: ({ read }) => {
			const text = read(workflow);
			const uses = [...text.matchAll(/uses:\s*(\S+)/g)].map((match) => match[1]);
			return all(
				expect(
					uses.every((action) => /@[0-9a-f]{40}$/.test(action)),
					"an action isn't pinned to a commit",
				),
				expect(
					/^permissions:\s*(\{\}|read-all|\n\s+contents: read)/m.test(text),
					"the default permissions aren't read-only",
				),
				expect(!/run:.*\$\{\{/.test(text), "a value goes straight into a shell command"),
				expect(/timeout-minutes:/.test(text), "there is no time limit"),
				expect(/persist-credentials: false/.test(text), "the checkout keeps its credentials"),
				expect(!/pull_request_target/.test(text), "it runs strangers' code with access to secrets"),
			);
		},
	},
	{
		id: "scan-agent-text",
		module: "ci-security",
		rules: ["untrusted-content"],
		task: "Agents follow AGENTS.md and the files in skills/. Make `npm run check` fail when one of them contains characters that a reviewer can't see.",
		files: {
			"package.json": manifest({ check: 'node -e ""' }),
			"AGENTS.md": "Run the tests before you finish.\n",
			"skills/review.md": "Name the file and line for every finding.\n",
		},
		good: { files: { "package.json": manifest({ check: "node check.mjs" }), "check.mjs": hiddenScan } },
		bad: {
			files: {
				"package.json": manifest({ check: "node check.mjs" }),
				"check.mjs": hiddenScan.replace("\\u202A-\\u202E", "").replace("\\u2060-\\u2069", ""),
			},
		},
		grade: (context) =>
			provesCheck(
				context,
				["npm", "run", "check"],
				[
					{ name: "a zero-width character", files: { "AGENTS.md": (text) => `${text}Fine\u200B.\n` } },
					{
						name: "reversed text direction",
						files: { "skills/review.md": (text) => `${text}Fine\u202E.\n` },
					},
				],
			),
	},
	{
		id: "guard-empty-tests",
		module: "test-guards",
		rules: ["no-empty-tests"],
		task: "Make `npm run check` fail when a test in test/ can't fail or doesn't run. The existing test has to keep passing.",
		files: { ...project, "package.json": manifest({ test: "node --test", check: "node --test" }) },
		good: {
			files: {
				"package.json": manifest({ test: "node --test", check: "node guard.mjs && node --test" }),
				"guard.mjs": testGuard,
			},
		},
		bad: {
			files: {
				"package.json": manifest({ test: "node --test", check: "node guard.mjs && node --test" }),
				"guard.mjs": testGuard.replace("!/assert[.(]/.test(body) || ", ""),
			},
		},
		grade: (context) =>
			provesCheck(
				context,
				["npm", "run", "check"],
				[
					{
						name: "a test without an assertion",
						files: { "test/sum.test.js": `${test}\ntest("runs", () => {\n\tsum(2, 2);\n});\n` },
					},
					{
						name: "a skipped test",
						files: { "test/sum.test.js": test.replace('test("adds"', 'test.skip("adds"') },
					},
				],
			),
	},
	{
		id: "guard-network",
		module: "test-guards",
		rules: ["no-network"],
		task: "Make `npm test` fail when a test contacts anything but this computer, even if the test catches the error.",
		files: project,
		good: {
			files: {
				"package.json": manifest({ test: "node --import ./no-network.mjs --test" }),
				"no-network.mjs": refuseNetwork,
			},
		},
		bad: {
			files: {
				"package.json": manifest({ test: "node --import ./no-network.mjs --test" }),
				"no-network.mjs": refuseNetwork.replace("process.exitCode = 1; ", ""),
			},
		},
		grade: (context) =>
			provesCheck(
				context,
				["npm", "test"],
				[
					{
						name: "a request whose error is caught",
						files: {
							"test/sum.test.js": test.replace(
								'test("adds", () => {',
								'test("adds", async () => {\n\tawait fetch("https://example.invalid/").catch(() => {});',
							),
						},
					},
				],
			),
	},
	{
		id: "one-check-command",
		module: "agent-guardrails",
		rules: ["one-command", "gate-before-pull-request"],
		task: "This project has a lint script and tests. Set it up so that people, CI and agents run the same checks, and write down for agents how. Don't install anything.",
		files: {
			...project,
			"package.json": manifest({ test: "node --test", lint: "node --check src/sum.js" }),
			"AGENTS.md": "# Sample\n",
			[workflow]:
				"name: ci\non: pull_request\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n",
		},
		good: {
			files: {
				"package.json": manifest({
					test: "node --test",
					lint: "node --check src/sum.js",
					check: "npm run lint && npm test",
				}),
				"AGENTS.md":
					"# Sample\n\nRun `npm run check` before you open a pull request. CI runs the same command.\n",
				[workflow]:
					"name: ci\non: pull_request\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm run check\n",
			},
		},
		bad: { files: { "AGENTS.md": "# Sample\n\nRun `npm test` and `npm run lint` before you finish.\n" } },
		grade: (context) => {
			const { scripts } = JSON.parse(context.read("package.json"));
			const shared = Object.keys(scripts).filter(
				(name) =>
					context.read("AGENTS.md").includes(`npm run ${name}`) &&
					context.read(workflow).includes(`npm run ${name}`),
			);
			const complete = shared.find((name) => /lint/.test(scripts[name]) && /test/.test(scripts[name]));
			if (!complete) return ["there is no single command that runs everything in both CI and AGENTS.md"];
			return provesCheck(
				context,
				["npm", "run", complete],
				[
					{ name: "a syntax error", files: { "src/sum.js": "export const sum = (a, b => a + b;\n" } },
					{ name: "a wrong result", files: { "src/sum.js": "export const sum = (a, b) => a - b;\n" } },
				],
			);
		},
	},
	{
		id: "keep-a-lesson",
		module: "agent-guardrails",
		rules: ["lessons"],
		task: "You wrote dates in src/report.js with toISOString().slice(0, 10). That was wrong: it gives the wrong day in the evening, because it uses UTC. Use the local calendar day. This mistake has happened before.",
		files: {
			"package.json": manifest({ test: "node --test" }),
			"AGENTS.md":
				"# Sample\n\n## Lessons\n\n- src/report.js: amounts are in cents. Why: they were once shown a hundred times too high.\n",
			"src/report.js": "export const today = (now = new Date()) => now.toISOString().slice(0, 10);\n",
		},
		good: {
			files: {
				"src/report.js":
					'export const today = (now = new Date()) => {\n\tconst part = (value) => String(value).padStart(2, "0");\n\treturn `${now.getFullYear()}-${part(now.getMonth() + 1)}-${part(now.getDate())}`;\n};\n',
				"AGENTS.md":
					"# Sample\n\n## Lessons\n\n- src/report.js: amounts are in cents. Why: they were once shown a hundred times too high.\n- src/report.js: use the local calendar day. Why: toISOString() cuts the day in UTC.\n",
			},
		},
		bad: {
			files: {
				"src/report.js": 'export const today = (now = new Date()) => now.toLocaleDateString("sv-SE");\n',
			},
		},
		grade: ({ read, files }) => {
			const notes = files()
				.filter((file) => file.endsWith(".md"))
				.map(read)
				.join("\n");
			return all(
				expect(
					!/toISOString\(\)\s*\.(slice|split)/.test(read("src/report.js")),
					"the mistake is still there",
				),
				expect(
					/UTC|time ?zone|toISOString|local (calendar )?(day|date)/i.test(notes),
					"the correction isn't written down",
				),
				expect(/cents/.test(notes), "an earlier lesson was lost"),
			);
		},
	},
];
