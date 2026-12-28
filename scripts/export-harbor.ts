/**
 * Writes the eval cases as Harbor tasks, so they run in containers and with every agent Harbor supports:
 *
 *   node scripts/export-harbor.ts <module> <empty folder> [rule]
 *
 * Each case becomes two tasks, in with/ and without/. With a rule, both sides have the module and only
 * the rule differs.
 */
import { cpSync, existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { getModule, loadCatalog, packageRoot, ruleIds } from "../src/catalog.ts";
import { type EvalCase, installSide, loadCases, prepare } from "../src/commands/eval.ts";
import { KitError, writeText } from "../src/util.ts";

const evals = join(packageRoot, "evals");
const reply = "/tmp/reply.md";

const config = (entry: EvalCase, side: string): string => `schema_version = "1.4"

[metadata]
category = "kitout"
tags = [${[entry.module, side, ...entry.rules].map((tag) => JSON.stringify(tag)).join(", ")}]

[verifier]
timeout_sec = 600.0

[agent]
timeout_sec = 1800.0

[environment]
build_timeout_sec = 900.0
cpus = 2
memory_mb = 4096
`;

const dockerfile = (
	entry: EvalCase,
): string => `FROM ${entry.requires?.includes("cargo") ? "rust:1-bookworm" : "node:22-bookworm"}
${entry.requires?.includes("cargo") ? "COPY --from=node:22-bookworm /usr/local/bin/node /usr/local/bin/node\n" : ""}WORKDIR /app
COPY repository/ /app/
RUN git init --quiet --initial-branch=main && git add --all \\
	&& git -c user.name=eval -c user.email=eval@example.invalid commit --quiet -m "Starting point"
`;

const verify = (id: string): string => `#!/bin/bash
mkdir -p /logs/verifier
if node /tests/evals/grade.mjs ${id} /app ${reply}; then reward=1; else reward=0; fi
echo "$reward" > /logs/verifier/reward.txt
`;

const solve = `#!/bin/bash
set -e
cp -R /solution/files/. /app/
cp /solution/reply.md ${reply}
`;

export async function exportHarbor(moduleId: string, folder: string, rule?: string): Promise<string[]> {
	if (existsSync(folder) && readdirSync(folder).length > 0) {
		throw new KitError("not-empty", `${folder} isn't empty.`);
	}
	const catalog = loadCatalog();
	const module = getModule(catalog, moduleId);
	if (rule !== undefined && !ruleIds(module).includes(rule)) {
		throw new KitError("usage", `${moduleId} has no rule "${rule}".`);
	}
	const cases = (await loadCases(evals)).filter((entry) => entry.module === moduleId);
	const tasks: string[] = [];
	for (const entry of cases) {
		for (const side of ["with", "without"]) {
			const repository = prepare(entry);
			try {
				const bare = side === "without" && rule === undefined;
				const goals = bare
					? ""
					: installSide(catalog, module, repository, side === "with" ? undefined : rule);
				const task = join(folder, side, entry.id);
				const instruction = `${entry.task}\n\nThe repository is in /app. When you're done, also write your final reply to ${reply}.${goals}\n`;
				writeText(join(task, "instruction.md"), instruction);
				writeText(join(task, "task.toml"), config(entry, side));
				writeText(join(task, "environment/Dockerfile"), dockerfile(entry));
				rmSync(join(repository, ".git"), { recursive: true, force: true });
				cpSync(repository, join(task, "environment/repository"), { recursive: true, verbatimSymlinks: true });
				writeText(join(task, "tests/test.sh"), verify(entry.id));
				for (const part of ["cases", "held-out", "lib.mjs", "grade.mjs"]) {
					cpSync(join(evals, part), join(task, "tests/evals", part), { recursive: true });
				}
				writeText(join(task, "solution/solve.sh"), solve);
				writeText(join(task, "solution/reply.md"), entry.good.reply ?? "");
				writeText(join(task, "solution/files/.keep"), "");
				for (const [file, text] of Object.entries(entry.good.files ?? {})) {
					writeText(join(task, "solution/files", file), text);
				}
				tasks.push(task);
			} finally {
				rmSync(repository, { recursive: true, force: true });
			}
		}
	}
	return tasks;
}

if (import.meta.main) {
	const [module, folder, rule] = process.argv.slice(2);
	if (module === undefined || folder === undefined) {
		console.error("Usage: node scripts/export-harbor.ts <module> <empty folder> [rule]");
		process.exit(1);
	}
	const tasks = await exportHarbor(module, folder, rule);
	console.log(`Wrote ${tasks.length} tasks to ${folder}. Run one side with: harbor run -p ${folder}/with`);
}
