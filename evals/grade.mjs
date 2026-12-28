/**
 * Grades one finished case outside kitout, for example in a container:
 *   node grade.mjs <case id> <repository> <file with the agent's reply>
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const [id, dir = ".", replyFile = ""] = process.argv.slice(2);
const load = async (folder) =>
	Promise.all(
		readdirSync(new URL(folder, import.meta.url)).map(async (file) => {
			const { default: cases } = await import(new URL(`${folder}/${file}`, import.meta.url).href);
			return cases;
		}),
	);
const entry = [...(await load("cases")), ...(await load("held-out"))].flat(2).find((one) => one.id === id);
if (!entry) throw new Error(`there is no case ${id}`);

const run = (command, args = []) => {
	const result = spawnSync(command, args, { cwd: dir, encoding: "utf8", timeout: 300_000 });
	return { code: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
};
const read = (path) => (existsSync(path) ? readFileSync(path, "utf8").replaceAll("\r\n", "\n") : "");
const problems = await entry.grade({
	dir,
	reply: read(replyFile),
	read: (file) => read(join(dir, file)),
	files: () =>
		run("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"])
			.stdout.split("\0")
			.filter(Boolean),
	run,
	write: (file, text) => {
		mkdirSync(dirname(join(dir, file)), { recursive: true });
		writeFileSync(join(dir, file), text);
	},
});
for (const problem of problems) console.log(problem);
process.exitCode = problems.length > 0 ? 1 : 0;
