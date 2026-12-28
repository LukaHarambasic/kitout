/** Runs every check at once, shows each output in one piece and fails if any of them failed. */
import { spawn } from "node:child_process";
import { packageRoot } from "../src/catalog.ts";

const checks = ["typecheck", "lint", "dead-code", "decisions", "catalogue", "proofs", "test"];

const codes = await Promise.all(
	checks.map(
		(name) =>
			new Promise<number>((resolve) => {
				const start = performance.now();
				// npm is a .cmd file on Windows and only starts through a shell there.
				const child = spawn(`npm run --silent ${name}`, { cwd: packageRoot, shell: true });
				let output = "";
				child.stdout.on("data", (data) => {
					output += data;
				});
				child.stderr.on("data", (data) => {
					output += data;
				});
				child.on("error", () => resolve(1));
				child.on("close", (code) => {
					const seconds = ((performance.now() - start) / 1000).toFixed(1);
					console.log(`\n${code === 0 ? "ok" : "FAILED"} ${name} (${seconds} s)\n${output.trim()}`);
					resolve(code ?? 1);
				});
			}),
	),
);
const failed = checks.filter((_, index) => codes[index] !== 0);
console.log(failed.length === 0 ? "\nEverything passed." : `\nFailed: ${failed.join(", ")}`);
process.exitCode = failed.length === 0 ? 0 : 1;
