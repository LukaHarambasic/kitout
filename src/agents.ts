import { KitError, run } from "./util.ts";

export interface AgentReply {
	reply: string;
	tokens: number;
	/** Dollars, if the agent reports them. */
	cost: number | null;
	model: string;
	failed: string | null;
}

export interface Agent {
	name: string;
	/** Runs one task in a folder with the agent the person already has. */
	run: (task: string, dir: string) => AgentReply;
}

const minutes = 30;

interface ClaudeResult {
	result?: string;
	is_error?: boolean;
	total_cost_usd?: number;
	usage?: Record<string, unknown>;
	modelUsage?: Record<string, unknown>;
}

/** Adds up the token fields and skips the nested details some agents report next to them. */
function sumTokens(usage: Record<string, unknown> | undefined): number {
	return Object.entries(usage ?? {})
		.filter(([key]) => /_tokens$/.test(key) && !/^cached|^reasoning/.test(key))
		.reduce((sum, [, value]) => sum + (typeof value === "number" ? value : 0), 0);
}

function claude(model: string | undefined): Agent {
	return {
		name: "claude-code",
		run: (task, dir) => {
			const args = [
				"-p",
				"--output-format",
				"json",
				"--no-session-persistence",
				// Personal settings and skills would leak into the side that runs without the rule.
				"--setting-sources",
				"project",
				"--permission-mode",
				"acceptEdits",
				"--allowedTools",
				"Bash Edit Write Read Glob Grep Skill",
				...(model === undefined ? [] : ["--model", model]),
			];
			const result = run("claude", args, { cwd: dir, input: task, timeout: minutes * 60_000 });
			if (result.missing) throw new KitError("no-agent", "claude is not installed.");
			try {
				const data = JSON.parse(result.stdout) as ClaudeResult;
				return {
					reply: data.result ?? "",
					tokens: sumTokens(data.usage),
					cost: data.total_cost_usd ?? null,
					model: Object.keys(data.modelUsage ?? {}).join(", ") || (model ?? "default"),
					failed: data.is_error ? (data.result ?? "unknown error") : null,
				};
			} catch {
				return broken(result.stderr || result.stdout, model);
			}
		},
	};
}

interface CodexEvent {
	type?: string;
	item?: { type?: string; text?: string };
	usage?: Record<string, unknown>;
}

function codex(model: string | undefined): Agent {
	return {
		name: "codex",
		run: (task, dir) => {
			const args = ["exec", "--json", "--skip-git-repo-check", "--sandbox", "workspace-write"];
			if (model !== undefined) args.push("--model", model);
			const result = run("codex", [...args, "-"], { cwd: dir, input: task, timeout: minutes * 60_000 });
			if (result.missing) throw new KitError("no-agent", "codex is not installed.");
			if (result.code !== 0) return broken(result.stderr, model);
			const events = result.stdout.split("\n").flatMap((line): CodexEvent[] => {
				try {
					return [JSON.parse(line) as CodexEvent];
				} catch {
					return [];
				}
			});
			const messages = events.filter((event) => event.item?.type === "agent_message");
			return {
				reply: messages.at(-1)?.item?.text ?? "",
				tokens: events.reduce((sum, event) => sum + sumTokens(event.usage), 0),
				cost: null,
				model: model ?? "default",
				failed: null,
			};
		},
	};
}

/** Any other agent: the task arrives on standard input, the answer is standard output. */
function custom(command: string): Agent {
	return {
		name: command,
		run: (task, dir) => {
			const result = run(command, [], { cwd: dir, input: task, timeout: minutes * 60_000, shell: true });
			if (result.code !== 0) return broken(result.stderr, undefined);
			return { reply: result.stdout, tokens: 0, cost: null, model: "unknown", failed: null };
		},
	};
}

const broken = (reason: string, model: string | undefined): AgentReply => ({
	reply: "",
	tokens: 0,
	cost: null,
	model: model ?? "default",
	failed: reason.trim().slice(0, 500) || "the agent stopped without an answer",
});

export function chooseAgent(name: string | undefined, model: string | undefined, command?: string): Agent {
	if (command !== undefined) return custom(command);
	const known: Record<string, (model: string | undefined) => Agent> = { claude, codex };
	const wanted = name ?? Object.keys(known).find((id) => !run(id, ["--version"]).missing);
	const make = known[wanted ?? ""];
	if (!make) {
		throw new KitError("no-agent", "No agent found to run the test cases with.", [
			"Use --agent claude, --agent codex, or --agent-command for anything else.",
		]);
	}
	return make(model);
}
