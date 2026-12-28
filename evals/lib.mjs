import {
	existsSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmdirSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

/** Helpers for graders. Each returns a list of problems; an empty list passes. */

/** Joins the results of several checks. */
export const all = (...results) => results.flat();

export const expect = (condition, problem) => (condition ? [] : [problem]);

/** Deletes a file and the folders that are empty without it, as moving it with git would. */
function remove(root, file) {
	rmSync(join(root, file), { force: true });
	for (let folder = dirname(file); folder !== "."; folder = dirname(folder)) {
		if (!existsSync(join(root, folder)) || readdirSync(join(root, folder)).length > 0) return;
		rmdirSync(join(root, folder));
	}
}

/**
 * Changes files, runs `attempt` and restores everything, including files the check itself wrote.
 * A change is the new text, a function of the old text, or null to delete the file.
 */
export function trial(context, files, attempt) {
	const known = new Set([...context.files(), ...Object.keys(files)].filter((file) => isThere(context, file)));
	const before = [...known]
		.filter((file) => lstatSync(join(context.dir, file)).isFile())
		.map((file) => [file, readFileSync(join(context.dir, file))]);
	try {
		for (const [file, change] of Object.entries(files)) {
			if (change === null) remove(context.dir, file);
			else context.write(file, typeof change === "function" ? change(context.read(file)) : change);
		}
		return attempt();
	} finally {
		for (const file of [...context.files(), ...Object.keys(files)]) {
			if (!known.has(file)) remove(context.dir, file);
		}
		for (const [file, bytes] of before) {
			const path = join(context.dir, file);
			if (existsSync(path) && readFileSync(path).equals(bytes)) continue;
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, bytes);
		}
	}
}

const isThere = (context, file) => existsSync(join(context.dir, file));

/** Runs a check command on the repository as it is, then with each planted mistake. */
export function provesCheck(context, [command, ...args], mistakes) {
	const clean = context.run(command, args);
	if (clean.code !== 0)
		return [`the check fails without a mistake: ${(clean.stderr || clean.stdout).slice(-300)}`];
	return mistakes.flatMap(({ name, files }) =>
		trial(context, files, () =>
			expect(context.run(command, args).code !== 0, `the check misses this mistake: ${name}`),
		),
	);
}

/** The opposite: changes that are none of this check's business have to pass. */
export const staysQuiet = (context, [command, ...args], changes) =>
	changes.flatMap(({ name, files }) =>
		trial(context, files, () =>
			expect(
				context.run(command, args).code === 0,
				`the check fails for something nobody asked for: ${name}`,
			),
		),
	);

/** Finds the text of the first string with this key in a JSON or JavaScript file. */
export function textOf(source, key) {
	const match = new RegExp(`["']?${key}["']?\\s*:\\s*(["'\`])((?:\\\\.|(?!\\1).)*)\\1`).exec(source);
	return match?.[2] ?? "";
}

export const words = (text) => text.trim().split(/\s+/).filter(Boolean).length;

/** Loads the exported `messages` of a file, however they are written. Returns a function from key to text. */
export function loadTexts(context, file) {
	const script = `import(${JSON.stringify(`./${file}`)}).then(({ messages }) => console.log(JSON.stringify(messages)))`;
	const { code, stdout } = context.run("node", ["--input-type=module", "--eval", script]);
	const messages = code === 0 ? JSON.parse(stdout) : {};
	return (key) => (typeof messages[key] === "string" ? messages[key].replaceAll("’", "'") : "");
}

export const sentences = (text) => text.split(/(?<=[.!?;])\s+/);
