import * as ui from "@clack/prompts";
import type { Catalog, KitModule } from "../catalog.ts";
import { detectStacks } from "../detect.ts";
import { readLock } from "../lock.ts";
import { formatBytes } from "../machine.ts";
import { findPlace } from "../place.ts";
import { add } from "./add.ts";
import { type CleanOptions, removeItems, scanMachine } from "./clean.ts";
import { evaluate } from "./eval.ts";

function answer<T>(value: T): Exclude<T, symbol> {
	if (ui.isCancel(value)) {
		ui.cancel("Stopped. Nothing else was changed.");
		process.exit(0);
	}
	return value as Exclude<T, symbol>;
}

export async function menu(catalog: Catalog): Promise<void> {
	ui.intro(`kitout ${catalog.version}`);
	const scope = answer(
		await ui.select({
			message: "Where should the rules apply?",
			options: [
				{ value: false, label: "This repository", hint: findPlace(false).root },
				{ value: true, label: "Everything an agent does for me", hint: "~/.kitout" },
			],
		}),
	);
	const place = findPlace(scope);
	const lock = readLock(place);
	const fits = (module: KitModule): boolean =>
		module.kind !== "run" && (module.scope === "either" || module.scope === place.scope);
	const options = [...catalog.modules.values()]
		.filter((module) => fits(module) && (!lock?.modules[module.id] || lock.modules[module.id]?.skipped))
		.map((module) => ({ value: module.id, label: module.id, hint: module.description }));
	if (options.length === 0) {
		ui.outro("Everything that fits is installed. kitout status looks for updates.");
		return;
	}
	if (!scope) ui.log.info(`Stacks: ${detectStacks(place.root).join(", ") || "none recognised"}`);
	const chosen = answer(await ui.multiselect({ message: "Which modules?", options, required: true }));
	const kinds = chosen.map((id) => catalog.modules.get(id)).filter((module) => module !== undefined);
	const ready = kinds.filter((module) => module.kind !== "adapt").map((module) => module.id);
	if (ready.length > 0) ui.log.message(add(catalog, place, ready).text);
	const build = kinds.filter((module) => module.kind === "adapt").map((module) => module.id);
	if (build.length > 0) {
		ui.note(
			`Set up ${build.join(" and ")} in this repository with \`npx kitout@${catalog.version} add ${build.join(" ")}\`.`,
			"Your agent has to build these. Tell it:",
		);
	}
	const level = answer(
		await ui.select({
			message: "Test the modules?",
			options: [
				{ value: "proofs" as const, label: "Proofs only", hint: "free, no model" },
				{ value: "quick" as const, label: "Quick set", hint: "uses your agent" },
				{ value: "full" as const, label: "Full set", hint: "uses your agent a lot" },
				{ value: "none" as const, label: "Not now" },
			],
		}),
	);
	if (level !== "none") {
		for (const { id, kind } of kinds) {
			if (kind !== "copy" && kind !== "adapt") continue;
			if (level !== "proofs") {
				ui.log.message((await evaluate(catalog, { module: id, level, yes: false })).text);
				if (!answer(await ui.confirm({ message: `Start the evals for ${id}?`, initialValue: false })))
					continue;
			}
			ui.log.message((await evaluate(catalog, { module: id, level, yes: true })).text);
		}
	}
	ui.outro("Done.");
}

export async function cleanMenu(options: CleanOptions): Promise<void> {
	ui.intro("kitout clean");
	const scan = scanMachine(options);
	for (const item of scan.kept) ui.log.info(`Kept ${item.kind} ${item.name}: ${item.why}`);
	if (scan.offered.length === 0) {
		ui.outro("Nothing to clean.");
		return;
	}
	const chosen = answer(
		await ui.multiselect({
			message: "What may go? Nothing is selected.",
			required: false,
			options: scan.offered.map((item) => ({
				value: item.id,
				label: `${item.kind}: ${item.name} (${formatBytes(item.bytes)})`,
				hint: `${item.why} Afterwards: ${item.cost}.`,
			})),
		}),
	);
	if (chosen.length === 0) {
		ui.outro("Nothing was deleted.");
		return;
	}
	if (
		!answer(await ui.confirm({ message: `Delete ${chosen.length} items for good?`, initialValue: false }))
	) {
		ui.outro("Nothing was deleted.");
		return;
	}
	// Time passed while the person was choosing, so look again before deleting.
	ui.outro(removeItems(scanMachine(options), chosen).text);
}
