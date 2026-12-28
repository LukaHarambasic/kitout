import { type Check, type KitModule, otherText, splitRules } from "./catalog.ts";
import { decisionPath, type Place } from "./place.ts";
import { parseFields } from "./records.ts";
import { readText } from "./util.ts";

/** One entry of a decision file, written by the agent. */
export interface Decision {
	id: string;
	status: string;
	fields: Map<string, string>;
	text: string;
}

export function readDecisions(place: Place, module: string): Map<string, Decision> {
	return parseDecisions(readText(decisionPath(place, module)) ?? "");
}

function parseDecisions(text: string): Map<string, Decision> {
	const decisions = new Map<string, Decision>();
	for (const section of text.split(/^## /m).slice(1)) {
		const match = /^([a-z0-9-]+): *([a-z]+) *\n?([\s\S]*)$/.exec(section);
		if (!match) continue;
		const [, id = "", status = "", body = ""] = match;
		decisions.set(id, { id, status, fields: parseFields(body), text: `## ${section.trim()}` });
	}
	return decisions;
}

const required: Record<string, string[]> = {
	adopted: ["does", "proof"],
	adapted: ["does", "differs", "why", "proof"],
	skipped: ["why", "revisit when"],
};

const isEmpty = (value: string | undefined): boolean =>
	value === undefined || /^(\W*|todo\b.*|tbd\b.*)$/i.test(value);

function problemsIn(decision: Decision, needs: string[]): string[] {
	return needs
		.filter((field) => isEmpty(decision.fields.get(field)))
		.map((field) => `${decision.id}: "${field[0]?.toUpperCase()}${field.slice(1)}:" is missing or empty.`);
}

/** The whole module was turned down with an entry named after it. */
export function moduleSkip(module: string, decisions: Map<string, Decision>): Decision | undefined {
	const entry = decisions.get(module);
	return entry?.status === "skipped" ? entry : undefined;
}

export function problemsInSkip(entry: Decision): string[] {
	return problemsIn(entry, required["skipped"] ?? []);
}

export function problemsInChecks(checks: Check[], decisions: Map<string, Decision>): string[] {
	return checks.flatMap((check) => {
		const decision = decisions.get(check.id);
		if (!decision) return [`${check.id}: no recorded decision.`];
		const needs = required[decision.status];
		if (!needs)
			return [`${check.id}: "${decision.status}" is not one of ${Object.keys(required).join(", ")}.`];
		return problemsIn(decision, needs);
	});
}

/** Rules whose installed text differs from the release, plus "text" for edits outside any rule. */
export function editedRules(module: KitModule, installed: Map<string, string | undefined>): string[] {
	const edited = new Set<string>();
	for (const [file, original] of module.files) {
		const upstream = splitRules(original);
		const here = splitRules(installed.get(file) ?? "");
		for (const id of new Set([...upstream.rules.keys(), ...here.rules.keys()])) {
			if (upstream.rules.get(id) !== here.rules.get(id)) edited.add(id);
		}
		if (upstream.rest !== here.rest) edited.add(otherText);
	}
	return [...edited];
}

export function problemsInEdits(edited: string[], decisions: Map<string, Decision>): string[] {
	return edited.flatMap((id) => {
		const decision = decisions.get(id);
		return decision ? problemsIn(decision, ["why"]) : [`${id}: edited here, but the reason isn't recorded.`];
	});
}
