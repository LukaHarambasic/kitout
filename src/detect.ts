import { join } from "node:path";
import { git, listFiles, readText } from "./util.ts";

/** Labels used in stack notes. A repository can have several. */
export type Stack =
	"TypeScript" | "JavaScript" | "Nuxt" | "TanStack" | "Tailwind" | "Rust" | "Android" | "macOS";

export function detectStacks(root: string): Stack[] {
	const tracked = git(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard");
	const files = tracked.code === 0 ? tracked.stdout.split("\0").filter(Boolean) : listFiles(root);
	const found = new Set<Stack>();
	const read = (file: string): string => readText(join(root, file)) ?? "";
	for (const file of files) {
		if (/(^|\/)(node_modules|vendor|fixtures)\//.test(file)) continue;
		const name = file.split("/").at(-1) ?? "";
		if (/\.(ts|tsx|mts)$/.test(name) || /^tsconfig.*\.json$/.test(name)) found.add("TypeScript");
		else if (/\.(js|jsx|mjs|cjs)$/.test(name)) found.add("JavaScript");
		else if (name === "Cargo.toml") found.add("Rust");
		else if (name === "AndroidManifest.xml") found.add("Android");
		else if (/^build\.gradle(\.kts)?$/.test(name) && /com\.android\./.test(read(file))) found.add("Android");
		else if (name === "Package.swift" || name === "project.pbxproj") found.add("macOS");
		else if (name === "package.json") {
			const text = read(file);
			if (/"nuxt"\s*:/.test(text)) found.add("Nuxt");
			if (/"@tanstack\//.test(text)) found.add("TanStack");
			if (/"tailwindcss"\s*:/.test(text)) found.add("Tailwind");
		}
	}
	// TypeScript projects nearly always hold a few JavaScript config files.
	if (found.has("TypeScript")) found.delete("JavaScript");
	return [...found].sort();
}
