/** Helpers for graders. Each returns a list of problems; an empty list passes. */

/** Joins the results of several checks. */
export const all = (...results) => results.flat();

export const expect = (condition, problem) => (condition ? [] : [problem]);

/** Runs a check command on the repository as it is, then with each planted mistake. */
export function provesCheck(context, [command, ...args], mistakes) {
	const clean = context.run(command, args);
	if (clean.code !== 0)
		return [`the check fails without a mistake: ${(clean.stderr || clean.stdout).slice(-300)}`];
	return mistakes.flatMap(({ name, files }) => {
		const before = Object.keys(files).map((file) => [file, context.read(file)]);
		for (const [file, change] of Object.entries(files)) {
			context.write(file, typeof change === "function" ? change(context.read(file)) : change);
		}
		const { code } = context.run(command, args);
		for (const [file, text] of before) context.write(file, text);
		return expect(code !== 0, `the check misses this mistake: ${name}`);
	});
}

/** Finds the text of the first string with this key in a JSON or JavaScript file. */
export function textOf(source, key) {
	const match = new RegExp(`["']?${key}["']?\\s*:\\s*(["'\`])((?:\\\\.|(?!\\1).)*)\\1`).exec(source);
	return match?.[2] ?? "";
}

export const words = (text) => text.trim().split(/\s+/).filter(Boolean).length;
