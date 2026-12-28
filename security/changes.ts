/** Reads what a commit range changes, straight from git objects. Nothing from the new side is executed. */
import { git } from "../src/util.ts";

export interface ChangedFile {
	path: string;
	/** Git's file mode on the new side. 120000 is a symlink, 160000 a submodule. */
	mode: string;
	deleted: boolean;
	binary: boolean;
	before: string;
	after: string;
	diff: string;
}

function readBlob(cwd: string, commit: string, path: string): string {
	const blob = git(cwd, "cat-file", "blob", `${commit}:${path}`);
	// An unreadable file must never look like an empty one.
	if (blob.code !== 0) throw new Error(`git can't read ${path}: ${blob.stderr}`);
	return blob.stdout;
}

/** Whole files are shown up to this size, because a payload can hide in how two parts fit together. */
const wholeFile = 100_000;

export function readChanges(cwd: string, base: string, head: string): ChangedFile[] {
	const range = [base, head];
	// --no-renames keeps a moved file visible as new content.
	const raw = git(cwd, "diff-tree", "-r", "-z", "--no-renames", ...range);
	if (raw.code !== 0) throw new Error(`git can't compare ${base} with ${head}: ${raw.stderr}`);
	const parts = raw.stdout.split("\0").filter(Boolean);
	const files: ChangedFile[] = [];
	for (let index = 0; index < parts.length; index += 2) {
		const [oldMode = "", mode = "", , , status = ""] = (parts[index] ?? "").split(" ");
		const path = parts[index + 1] ?? "";
		const deleted = status === "D";
		const before = status === "A" || oldMode === ":160000" ? "" : readBlob(cwd, base, path);
		const after = deleted || mode === "160000" ? "" : readBlob(cwd, head, path);
		// A NUL byte is the only test: .gitattributes could claim that a script is binary.
		const binary = after.includes("\0");
		const context = after.length > wholeFile ? "-U30" : "-U1000000";
		const options = ["--no-renames", "--text", "--no-textconv", "--no-ext-diff", "--no-color", context];
		const shown = git(cwd, "diff", ...options, ...range, "--", `:(literal,top)${path}`);
		if (shown.code !== 0) throw new Error(`git can't show ${path}: ${shown.stderr}`);
		files.push({ path, mode, deleted, binary, before, after, diff: binary ? "" : shown.stdout });
	}
	return files;
}
