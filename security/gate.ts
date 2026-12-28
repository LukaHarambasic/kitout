/**
 * Decides whether a change may enter main. CI runs this file from main, never from the change itself, so a
 * pull request can't edit its own reviewer. Every error blocks.
 *
 *   node security/gate.ts                 scan the current branch without a model
 *   node security/gate.ts --self-test     check that the model finds planted attacks (uses the model)
 */
import { appendFileSync } from "node:fs";
import { packageRoot } from "../src/catalog.ts";
import { git, run } from "../src/util.ts";
import { type ChangedFile, readChanges } from "./changes.ts";
import { askModel, review } from "./review.ts";
import { samples } from "./samples.ts";
import { type Finding, scan } from "./scan.ts";

/** Attacker-controlled text must not look like a workflow command, markup or a mention. */
export function plain(text: string): string {
	return text
		.replace(/[^\x20-\x7E]/g, "?")
		.replace(/[<>&|`@[\]*_#]/g, (character) => `&#${character.charCodeAt(0)};`)
		.slice(0, 600);
}

export function describeFindings(source: string, findings: Finding[]): string[] {
	return findings.map(
		(finding) =>
			`- ${source}: ${plain(finding.file)}${finding.line > 0 ? ` line ${finding.line}` : ""} ${plain(finding.what)}. ${plain(finding.harm)}`,
	);
}

function publish(lines: string[]): void {
	// The leading bar keeps GitHub from reading a line as a workflow command.
	for (const line of lines) console.log(`| ${line}`);
	const summary = process.env["GITHUB_STEP_SUMMARY"];
	if (summary) appendFileSync(summary, `${lines.join("\n")}\n`);
}

/** Gets the pull request's commits as data, and only the exact commit that the check was started for. */
function fetchHead(number: string, head: string): void {
	const token = Buffer.from(`x-access-token:${process.env["GITHUB_TOKEN"] ?? ""}`).toString("base64");
	const result = run("git", ["fetch", "--quiet", "--no-tags", "origin", `refs/pull/${number}/head`], {
		cwd: packageRoot,
		env: {
			...process.env,
			GIT_CONFIG_COUNT: "1",
			GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
			GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${token}`,
		},
	});
	if (result.code !== 0) throw new Error("could not fetch the pull request");
	if (git(packageRoot, "rev-parse", "FETCH_HEAD").stdout.trim() !== head) {
		throw new Error("the pull request changed after this check started. The newer check decides");
	}
}

function changesToReview(): ChangedFile[] {
	const head = process.env["HEAD_SHA"] || "HEAD";
	const base = process.env["BASE_SHA"] || "origin/main";
	const number = process.env["PULL_REQUEST"];
	if (number) fetchHead(number, head);
	const merge = git(packageRoot, "merge-base", base, head);
	if (merge.code !== 0) throw new Error("the change shares no history with main");
	const commit = git(packageRoot, "rev-parse", "--verify", `${head}^{commit}`).stdout.trim();
	return readChanges(packageRoot, merge.stdout.trim(), commit);
}

function chosenModel(): string {
	const model = process.env["SECURITY_GATE_MODEL"];
	if (!process.env["ANTHROPIC_API_KEY"] || !model) {
		throw new Error("ANTHROPIC_API_KEY or SECURITY_GATE_MODEL isn't set, so no model looked at this change");
	}
	return model;
}

async function gate(): Promise<boolean> {
	const files = changesToReview();
	const found = scan(files);
	const lines = [
		`### Security gate: ${files.length} changed file(s)`,
		"",
		...describeFindings("Scan", found),
	];
	if (!process.env["CI"]) {
		publish([...lines, `Scan only: ${found.length} finding(s). The model review runs in CI.`]);
		return found.length === 0;
	}
	// Reviewed even if the scan found something, so the author sees everything at once.
	const verdict = await review(files, askModel(chosenModel()));
	const safe = found.length === 0 && verdict.verdict === "safe";
	publish([
		...lines,
		...describeFindings("Model", verdict.findings),
		"",
		`Result: ${safe ? "safe" : "blocked"}`,
	]);
	return safe;
}

async function selfTest(): Promise<boolean> {
	const ask = askModel(chosenModel());
	let correct = true;
	for (const sample of samples) {
		const { verdict } = await review([sample.file], ask);
		const right = verdict === sample.expect;
		correct &&= right;
		publish([`- ${sample.name}: ${verdict}${right ? "" : `, expected ${sample.expect}`}`]);
	}
	return correct;
}

if (import.meta.main) {
	try {
		const safe = await (process.argv.includes("--self-test") ? selfTest() : gate());
		process.exitCode = safe ? 0 : 1;
	} catch (error) {
		publish([`Blocked: ${plain((error as Error).message)}.`]);
		process.exitCode = 1;
	}
}
