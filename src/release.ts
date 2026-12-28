import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Catalog, loadCatalog, releaseNumber } from "./catalog.ts";
import { kitoutHome } from "./place.ts";
import { KitError, run } from "./util.ts";

/**
 * Older and newer releases come from npm as data: they're unpacked and read, never executed.
 * KITOUT_RELEASES can point to a folder with one release per numbered subfolder, for tests and offline use.
 */
const local = (): string | undefined => process.env["KITOUT_RELEASES"];

/** The newest published release, or the running one if that is newer or nothing is published yet. */
export function newestRelease(running: number): number {
	const folder = local();
	if (folder !== undefined) {
		return Math.max(running, ...readdirSync(folder).map(Number).filter(Number.isInteger));
	}
	const result = run("npm", ["view", "kitout", "version", "--json"], { timeout: 60_000 });
	if (result.code === 0) return Math.max(running, releaseNumber(JSON.parse(result.stdout) as string));
	if (/E404/.test(result.stdout + result.stderr)) return running;
	throw new KitError("registry-unreachable", "Could not ask npm for the newest kitout release.", [
		firstLine(result.stderr),
	]);
}

export function loadRelease(version: number, running: Catalog): Catalog {
	if (version === running.version) return running;
	const folder = local();
	if (folder !== undefined) {
		const root = join(folder, String(version));
		if (!existsSync(root)) throw new KitError("no-release", `Release ${version} is not in ${folder}.`);
		return loadCatalog(root);
	}
	return loadCatalog(fetchPackage("kitout", version));
}

/** Downloads one npm package into the cache and returns its folder. npm verifies the integrity hash. */
export function fetchPackage(name: string, version: number): string {
	const cache = join(kitoutHome(), "cache");
	const target = join(cache, `${name}-${version}`);
	if (existsSync(join(target, "package.json"))) return target;
	const work = mkdtempSync(join(tmpdir(), "kitout-"));
	try {
		const packed = run("npm", ["pack", `${name}@${version}.0.0`, "--ignore-scripts", "--silent"], {
			cwd: work,
			timeout: 120_000,
		});
		const tarball = readdirSync(work).find((file) => file.endsWith(".tgz"));
		if (packed.code !== 0 || tarball === undefined) {
			throw new KitError("no-release", `Could not download ${name} ${version} from npm.`, [
				firstLine(packed.stderr),
			]);
		}
		mkdirSync(cache, { recursive: true });
		const staging = mkdtempSync(join(cache, "tmp-"));
		const unpacked = run("tar", ["-xzf", tarball, "-C", staging, "--strip-components=1"], { cwd: work });
		if (unpacked.code !== 0)
			throw new KitError("no-release", `Could not unpack ${tarball}.`, [unpacked.stderr]);
		rmSync(target, { recursive: true, force: true });
		renameSync(staging, target);
		return target;
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}

function firstLine(text: string): string {
	return text.split("\n").find((line) => line.trim() !== "") ?? "npm gave no reason.";
}
