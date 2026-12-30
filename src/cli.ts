#!/usr/bin/env node
import { parseArgs } from "node:util";
import { loadCatalog } from "./catalog.ts";
import { add } from "./commands/add.ts";
import { type CleanOptions, clean } from "./commands/clean.ts";
import { diff } from "./commands/diff.ts";
import { type EvalOptions, evaluate, type Level } from "./commands/eval.ts";
import { exportModule } from "./commands/export.ts";
import { list } from "./commands/list.ts";
import { cleanMenu, menu } from "./commands/menu.ts";
import { probe } from "./commands/probe.ts";
import { prompt } from "./commands/prompt.ts";
import { record } from "./commands/record.ts";
import { status } from "./commands/status.ts";
import { setInbox, suggest } from "./commands/suggest.ts";
import { tune } from "./commands/tune.ts";
import { isCloudMachine } from "./machine.ts";
import { findPlace } from "./place.ts";
import { KitError, type Output } from "./util.ts";

const help = `kitout: repository standards your coding agent installs, adapts and explains.

  kitout                       Menu for people
  kitout list                  Modules, detected stacks and what is installed
  kitout add <module>...       Copy files, or print the goals to build against
      --global                 Install for you instead of the repository
      --into-repository        Put a global module into this repository, for cloud agents
  kitout record <module>...    Update the lockfile; refuses if a decision is missing
      --reviewed <release>     The release you compared with in kitout diff
  kitout probe [id]...         Plants mistakes in throwaway copies and shows which ones your checks miss
      --jobs <n>               Copies at once (default: half the processor cores)
  kitout status                Newer releases and local changes
  kitout diff <module>         What changed, why, and what you decided here
      --to <release>           Compare with this release instead of the newest
      --apply                  Write new text and three-way merges
  kitout eval [module]         Test cases with and without the module, after asking
      --level proofs|quick|full   proofs is free and the default
      --rule <id>              Measure one rule
      --agent claude|codex     --model <name>, --agent-command <command>
      --budget <dollars>       --cases <folder>, --yes
  kitout suggest <text|link>   Put a tip into the inbox
      --file <path>            Attach a screenshot
      --inbox <owner/name>     Use this private repository from now on
  kitout export <module>       A global module as text for a chat app
      --out <folder>           Write a skill folder instead
  kitout clean                 Report leftovers; deletes nothing by itself
      --root <folder>          Where to look for repositories, repeatable
      --days <n>               Unused for this long (default 7)
      --delete <id>,<id>       --confirmed after an explicit yes
      --here                   Scan a cloud machine anyway
  kitout tune                  Report settings that could speed up builds
      --try <setting> --command <build>   --runs <n> (default 5), --confirmed
      --undo <setting>
  kitout prompt setup|update|clean        Text for an agent or a scheduled task

Every command takes --json.`;

const { values, positionals } = parse();

function parse() {
	try {
		return parseArgs({
			allowPositionals: true,
			options: {
				json: { type: "boolean", default: false },
				global: { type: "boolean", short: "g", default: false },
				help: { type: "boolean", short: "h", default: false },
				version: { type: "boolean", short: "v", default: false },
				"into-repository": { type: "boolean", default: false },
				reviewed: { type: "string" },
				to: { type: "string" },
				apply: { type: "boolean", default: false },
				level: { type: "string", default: "proofs" },
				rule: { type: "string" },
				agent: { type: "string" },
				model: { type: "string" },
				"agent-command": { type: "string" },
				budget: { type: "string" },
				cases: { type: "string" },
				yes: { type: "boolean", default: false },
				file: { type: "string" },
				inbox: { type: "string" },
				out: { type: "string" },
				root: { type: "string", multiple: true },
				days: { type: "string", default: "7" },
				delete: { type: "string" },
				confirmed: { type: "boolean", default: false },
				here: { type: "boolean", default: false },
				try: { type: "string" },
				undo: { type: "string" },
				command: { type: "string" },
				runs: { type: "string", default: "5" },
				jobs: { type: "string" },
			},
		});
	} catch (error) {
		fail(new KitError("usage", (error as Error).message, ["kitout --help lists every option."]));
	}
}

function fail(error: unknown): never {
	const known = error instanceof KitError;
	const message = error instanceof Error ? error.message : String(error);
	if (process.argv.includes("--json")) {
		const body = { code: known ? error.code : "unexpected", message, details: known ? error.details : [] };
		console.log(JSON.stringify({ ok: false, error: body }, null, 2));
	} else {
		console.error([message, ...(known ? error.details : [])].join("\n  "));
		if (!known && error instanceof Error) console.error(error.stack);
	}
	process.exit(1);
}

/** Leaves out options that weren't given, so the commands see their own defaults. */
function given<K extends string, V>(entries: Record<K, V | undefined>): Partial<Record<K, V>> {
	return Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== undefined)) as Partial<
		Record<K, V>
	>;
}

function positive(name: string, value: string): number;
function positive(name: string, value: string | undefined): number | undefined;
function positive(name: string, value: string | undefined): number | undefined {
	if (value === undefined) return undefined;
	const number = Number(value);
	if (!(number > 0)) throw new KitError("usage", `--${name} needs a number above zero.`);
	return number;
}

function whole(name: string, value: string | undefined): number | undefined {
	const number = positive(name, value);
	if (number !== undefined && !Number.isInteger(number)) {
		throw new KitError("usage", `--${name} needs a whole number.`);
	}
	return number;
}

const isTerminal = Boolean(process.stdin.isTTY && process.stdout.isTTY) && !values.json;

async function main(): Promise<Output | undefined> {
	const [command, ...rest] = positionals;
	const catalog = loadCatalog();
	const place = findPlace(values.global);
	if (values.version) return { data: { kitout: catalog.version }, text: String(catalog.version) };
	if (values.help || command === "help") return { data: { help }, text: help };
	switch (command) {
		case undefined:
			if (!isTerminal) return list(catalog, place);
			await menu(catalog);
			return undefined;
		case "list":
			return list(catalog, place);
		case "add":
			return add(catalog, place, rest, { intoRepository: values["into-repository"] });
		case "record":
			return record(catalog, place, rest, whole("reviewed", values.reviewed));
		case "probe":
			return probe(place, { ids: rest, ...given({ jobs: whole("jobs", values.jobs) }) });
		case "status":
			return status(catalog, place);
		case "diff":
			return diff(catalog, place, rest[0], {
				...given({ to: whole("to", values.to) }),
				apply: values.apply,
			});
		case "eval":
			return evaluate(catalog, evalOptions(rest[0]));
		case "suggest":
			return values.inbox === undefined ? suggest(rest.join(" "), values.file) : setInbox(values.inbox);
		case "export":
			return exportModule(catalog, rest[0], values.out);
		case "prompt":
			return prompt(catalog, rest[0], values.global);
		case "tune":
			return tune(place.root, {
				...given({ attempt: values.try, undo: values.undo, command: values.command }),
				runs: whole("runs", values.runs) ?? 5,
				confirmed: values.confirmed,
			});
		case "clean": {
			const options: CleanOptions = {
				roots: values.root ?? [process.cwd()],
				days: positive("days", values.days),
				remove: values.delete?.split(",").filter(Boolean) ?? [],
				confirmed: values.confirmed,
				here: values.here,
			};
			if (!isTerminal || options.remove.length > 0 || (isCloudMachine() && !options.here))
				return clean(options);
			await cleanMenu(options);
			return undefined;
		}
		default:
			throw new KitError("usage", `"${command}" is not a kitout command.`, ["kitout --help lists them."]);
	}
}

function evalOptions(module: string | undefined): EvalOptions {
	const { level } = values;
	if (level !== "proofs" && level !== "quick" && level !== "full") {
		throw new KitError("usage", "--level is proofs, quick or full.");
	}
	return {
		...given({
			module,
			agent: values.agent,
			model: values.model,
			agentCommand: values["agent-command"],
			rule: values.rule,
			cases: values.cases,
		}),
		...given({ budget: positive("budget", values.budget) }),
		level: level satisfies Level,
		yes: values.yes,
	};
}

try {
	const output = await main();
	if (output) {
		console.log(
			values.json ? JSON.stringify({ ok: true, ...(output.data as object) }, null, 2) : output.text,
		);
		process.exitCode = output.exitCode ?? 0;
	}
} catch (error) {
	fail(error);
}
