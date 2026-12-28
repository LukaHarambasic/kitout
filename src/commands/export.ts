import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Catalog, getModule } from "../catalog.ts";
import { readLock, writeLock } from "../lock.ts";
import { findPlace } from "../place.ts";
import { KitError, type Output, readText, writeText } from "../util.ts";

/** Chat apps can't run the CLI, so the person pastes a text block or uploads a skill folder. */
export function exportModule(catalog: Catalog, id: string | undefined, folder: string | undefined): Output {
	if (id === undefined) throw new KitError("usage", "Which module? For example: kitout export plain-writing");
	const module = getModule(catalog, id);
	if (module.kind !== "copy" || module.scope === "repository") {
		throw new KitError("wrong-place", `${id} makes no sense in a chat app. Only global copy modules do.`);
	}
	const place = findPlace(true);
	const lock = readLock(place) ?? { kitout: catalog.version, modules: {} };
	const files = new Map(
		[...module.files].map(([file, text]) => [
			file,
			// The person's own edited version wins over the released text.
			readText(join(place.root, ".agents/skills", id, file)) ?? text,
		]),
	);
	const style = readText(join(place.state, "style", `${id}.md`));
	let text: string;
	if (folder === undefined) {
		text = [...files.values(), ...(style ? [`## My own style\n\n${style}`] : [])].map(plain).join("\n\n");
	} else {
		const target = resolve(folder, id);
		mkdirSync(target, { recursive: true });
		for (const [file, content] of files) writeText(join(target, file), content);
		if (style) writeText(join(target, "my-style.md"), style);
		text = `Skill written to ${target}. Upload it in your chat app's settings.`;
	}
	lock.exports = { ...lock.exports, [id]: catalog.version };
	writeLock(place, lock);
	return { data: { module: id, release: catalog.version, text }, text };
}

const plain = (text: string): string =>
	text
		.replace(/^---\n[\s\S]*?\n---\n/, "")
		.replace(/^<!-- rule: .* -->\n/gm, "")
		.trim();
