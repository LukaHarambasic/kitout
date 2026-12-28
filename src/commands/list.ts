import type { Catalog } from "../catalog.ts";
import { detectStacks } from "../detect.ts";
import { readLock } from "../lock.ts";
import type { Place } from "../place.ts";
import { type Output, table } from "../util.ts";
import { setupSteps } from "./prompt.ts";

export function list(catalog: Catalog, place: Place): Output {
	const lock = readLock(place);
	const stacks = place.scope === "repository" ? detectStacks(place.root) : [];
	const modules = [...catalog.modules.values()].map((module) => {
		const locked = lock?.modules[module.id];
		return {
			id: module.id,
			kind: module.kind,
			scope: module.scope,
			description: module.description,
			fitsHere: module.scope === "either" || module.scope === place.scope,
			state: locked === undefined ? "available" : locked.skipped ? "skipped" : "installed",
			...(locked === undefined ? {} : { reviewed: locked.reviewed }),
			...(module.command === undefined ? {} : { command: module.command }),
		};
	});
	const rows = modules.map((module) => [
		module.id,
		module.kind,
		module.state === "available" ? module.scope : `${module.state} (${module.reviewed})`,
		module.description,
	]);
	return {
		data: { release: catalog.version, place: place.root, stacks, modules },
		text: [
			`kitout ${catalog.version} in ${place.root}`,
			...(place.scope === "repository" ? [`Stacks: ${stacks.join(", ") || "none recognised"}`] : []),
			"",
			table([["Module", "Kind", "Scope or state", "What it does"], ...rows]),
			"",
			setupSteps(catalog.version, place.scope === "global"),
		].join("\n"),
	};
}
