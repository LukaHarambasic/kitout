import { createHash } from "node:crypto";
import { existsSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import {
	appendLog,
	type FolderFacts,
	formatBytes,
	inspectFolder,
	isCloudMachine,
	isInside,
	isSymlink,
	openFolders,
	rebuildable,
} from "../machine.ts";
import { git, KitError, type Output, run } from "../util.ts";

export interface CleanOptions {
	roots: string[];
	days: number;
	/** IDs from a report. The person has to confirm them. */
	remove: string[];
	confirmed: boolean;
	/** Run on a cloud machine anyway. */
	here: boolean;
}

type ItemKind = "worktree" | "branch" | "build output" | "cache" | "container" | "simulator";
interface Item {
	/** Changes when the item changes, so an old report can't delete something newer. */
	id: string;
	kind: ItemKind;
	name: string;
	bytes: number;
	why: string;
	cost: string;
}
interface Kept {
	kind: ItemKind;
	name: string;
	why: string;
	details: string[];
}
interface Candidate extends Item {
	remove: () => void;
}
interface Scan {
	offered: Candidate[];
	kept: Kept[];
}
interface Context {
	days: number;
	open: string[] | undefined;
	scan: Scan;
}

export function scanMachine(options: CleanOptions): Scan {
	const context: Context = { days: options.days, open: openFolders(), scan: { offered: [], kept: [] } };
	for (const repository of findRepositories(options.roots)) scanRepository(repository, context);
	scanCaches(context);
	scanContainers(context);
	scanSimulators(context);
	context.scan.offered.sort((a, b) => b.bytes - a.bytes);
	return context.scan;
}

export function clean(options: CleanOptions): Output {
	if (isCloudMachine() && !options.here) {
		return {
			data: { skipped: true, offered: [], kept: [] },
			text: "This looks like a temporary cloud machine, so there is nothing worth cleaning. --here scans anyway.",
		};
	}
	const scan = scanMachine(options);
	if (options.remove.length === 0) return report(scan);
	if (!options.confirmed) {
		throw new KitError(
			"needs-confirmation",
			"Nothing was deleted. Show your user these items and ask first.",
			[
				...options.remove.map((id) => {
					const item = scan.offered.find((offer) => offer.id === id);
					return item
						? `${id}: ${item.kind} ${item.name} (${formatBytes(item.bytes)})`
						: `${id}: not offered`;
				}),
				"After an explicit yes, run the same command with --confirmed.",
			],
		);
	}
	return removeItems(scan, options.remove);
}

/** The scan ran just now, so an ID only matches if the item still looks the way it did in the report. */
export function removeItems(scan: Scan, ids: string[]): Output {
	const results = ids.map((id) => {
		const item = scan.offered.find((offer) => offer.id === id);
		if (!item) return { id, removed: false, note: "changed since the report or not safe to delete" };
		const { remove, ...facts } = item;
		try {
			remove();
			appendLog("clean-log.jsonl", { action: "removed", ...facts });
			return { id, removed: true, note: `${item.kind} ${item.name}, ${formatBytes(item.bytes)}` };
		} catch (error) {
			return { id, removed: false, note: (error as Error).message };
		}
	});
	return {
		data: { results },
		text: results.map((r) => `${r.removed ? "Deleted" : "Kept"} ${r.id}: ${r.note}`).join("\n"),
		exitCode: results.every((result) => result.removed) ? 0 : 1,
	};
}

function report(scan: Scan): Output {
	const offered = scan.offered.map(({ remove: _, ...item }) => item);
	const total = offered.reduce((sum, item) => sum + item.bytes, 0);
	const lines = [
		`Could go: ${offered.length} items, ${formatBytes(total)}. Nothing has been deleted.`,
		...offered.map(
			(item) =>
				`  ${item.id}  ${formatBytes(item.bytes).padStart(8)}  ${item.kind}  ${item.name}\n            ${item.why} Afterwards: ${item.cost}.`,
		),
		"",
		`Kept for safety: ${scan.kept.length}`,
		...scan.kept.flatMap((item) => [
			`  ${item.kind}  ${item.name}: ${item.why}`,
			...item.details.slice(0, 5).map((detail) => `    ${detail}`),
			...(item.details.length > 5 ? [`    and ${item.details.length - 5} more`] : []),
		]),
	];
	if (offered.length > 0) lines.push("", "To delete: kitout clean --delete <id>,<id>");
	return { data: { offered, kept: scan.kept, bytes: total }, text: lines.join("\n") };
}

function offer(context: Context, item: Omit<Candidate, "id">, state: string): void {
	const id = createHash("sha256").update(`${item.kind}\0${item.name}\0${state}`).digest("hex").slice(0, 8);
	context.scan.offered.push({ id, ...item });
}

function keep(context: Context, kind: ItemKind, name: string, why: string, details: string[] = []): void {
	context.scan.kept.push({ kind, name, why, details });
}

function findRepositories(roots: string[]): string[] {
	const found = new Set<string>();
	const visit = (folder: string, depth: number): void => {
		if (existsSync(join(folder, ".git"))) {
			// A linked worktree leads to the same repository as its main folder.
			const common = git(folder, "rev-parse", "--path-format=absolute", "--git-common-dir");
			if (common.code === 0) found.add(realpathSync(common.stdout.trim()));
			return;
		}
		if (depth === 0) return;
		for (const entry of readdirSync(folder, { withFileTypes: true })) {
			if (entry.isDirectory() && !entry.name.startsWith(".") && !rebuildable.has(entry.name)) {
				visit(join(folder, entry.name), depth - 1);
			}
		}
	};
	for (const root of roots) if (existsSync(root)) visit(resolve(root), 4);
	return [...found];
}

interface Worktree {
	path: string;
	head: string;
	branch: string | undefined;
	locked: boolean;
	main: boolean;
}

function listWorktrees(gitDir: string): Worktree[] {
	const blocks = git(gitDir, "worktree", "list", "--porcelain", "-z").stdout.split("\0\0").filter(Boolean);
	return blocks.map((block, index) => {
		const lines = block.split("\0");
		const value = (key: string): string | undefined =>
			lines.find((line) => line.startsWith(`${key} `))?.slice(key.length + 1);
		return {
			path: value("worktree") ?? "",
			head: value("HEAD") ?? "",
			branch: value("branch")?.replace("refs/heads/", ""),
			locked: lines.some((line) => line === "locked" || line.startsWith("locked ")),
			main: index === 0,
		};
	});
}

function defaultBranch(gitDir: string): string | undefined {
	const remote = git(gitDir, "symbolic-ref", "--quiet", "refs/remotes/origin/HEAD").stdout.trim();
	if (remote !== "") return remote;
	const guesses = [
		"refs/remotes/origin/main",
		"refs/remotes/origin/master",
		"refs/heads/main",
		"refs/heads/master",
	];
	return guesses.find((ref) => git(gitDir, "rev-parse", "--verify", "--quiet", ref).code === 0);
}

const protectedBranches =
	/^(main|master|develop|development|trunk|staging|production|gh-pages|release([/-].*)?)$/;

type Merge = { merged: true; how: string } | { merged: false; why: string };

/** Decides whether a commit is safely part of the default branch, also after a squash merge. */
function mergeState(gitDir: string, head: string, branch: string | undefined, target: string): Merge {
	if (git(gitDir, "merge-base", "--is-ancestor", head, target).code === 0) {
		return { merged: true, how: `Merged into ${target.replace(/^refs\/(heads|remotes)\//, "")}.` };
	}
	const pull = branch === undefined ? undefined : mergedPullRequest(gitDir, branch, head);
	if (pull !== undefined) return { merged: true, how: `Squash-merged as pull request ${pull}.` };
	const elsewhere = git(gitDir, "rev-list", "--count", head, "--not", "--remotes", target).stdout.trim();
	if (elsewhere !== "0") return { merged: false, why: `${elsewhere} commit(s) exist nowhere else` };
	return { merged: false, why: "pushed but not merged" };
}

/** The merged pull request must have ended at exactly this commit. Later local commits aren't in it. */
function mergedPullRequest(gitDir: string, branch: string, head: string): number | undefined {
	const url = git(gitDir, "remote", "get-url", "origin").stdout.trim();
	const slug = /github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url);
	if (!slug) return undefined;
	const [, owner, name] = slug;
	const query = `repos/${owner}/${name}/pulls?state=closed&head=${encodeURIComponent(`${owner}:${branch}`)}`;
	const result = run("gh", ["api", query], { timeout: 20_000 });
	if (result.code !== 0) return undefined;
	const pulls = JSON.parse(result.stdout) as {
		number: number;
		merged_at: string | null;
		head: { sha: string };
	}[];
	return pulls.find((pull) => pull.merged_at !== null && pull.head.sha === head)?.number;
}

function scanRepository(gitDir: string, context: Context): void {
	const worktrees = listWorktrees(gitDir);
	const target = defaultBranch(gitDir);
	for (const worktree of worktrees) {
		if (!existsSync(worktree.path)) continue;
		const offered = !worktree.main && scanWorktree(gitDir, worktree, target, context);
		// The whole worktree is on offer already, so its build output isn't listed twice.
		if (!offered) scanBuildOutput(worktree.path, context);
	}
	if (target !== undefined) scanBranches(gitDir, worktrees, target, context);
}

function scanWorktree(gitDir: string, tree: Worktree, target: string | undefined, context: Context): boolean {
	const refuse = (why: string, details: string[] = []): false => {
		keep(context, "worktree", tree.path, why, details);
		return false;
	};
	if (tree.locked) return refuse("locked");
	const changed = git(tree.path, "status", "--porcelain", "-z", "--untracked-files=all");
	if (changed.code !== 0) return refuse("git can't read its state");
	const files = changed.stdout.split("\0").filter(Boolean);
	if (files.length > 0) return refuse("uncommitted or untracked files", files);
	const ignored = ignoredFiles(tree.path);
	if (ignored.lasting.length > 0) return refuse("ignored files that can't be rebuilt", ignored.lasting);
	if (target === undefined) return refuse("no default branch to compare with");
	const state = mergeState(gitDir, tree.head, tree.branch, target);
	if (!state.merged) return refuse(state.why);
	const facts = inspectFolder(tree.path);
	const busy = busyReason(tree.path, facts, context);
	if (busy) return refuse(busy);
	offer(
		context,
		{
			kind: "worktree",
			name: tree.path,
			bytes: facts.bytes,
			why: `${state.how} Clean and unused for ${context.days} days.`,
			cost: tree.branch ? `the branch ${tree.branch} stays` : "nothing is lost",
			remove: () => {
				const result = git(gitDir, "worktree", "remove", tree.path);
				if (result.code !== 0) throw new Error(result.stderr.trim());
			},
		},
		tree.head,
	);
	return true;
}

/** Ignored paths in a checkout, split into those a build recreates and those it can't. */
function ignoredFiles(path: string): { lasting: string[]; folders: string[] } {
	const list = git(path, "ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory");
	const lasting: string[] = [];
	const folders: string[] = [];
	for (const entry of list.stdout.split("\0").filter(Boolean)) {
		const name = basename(entry);
		const full = join(path, entry);
		if (entry.endsWith("/") && rebuildable.has(name) && !isSymlink(full.replace(/\/$/, "")))
			folders.push(entry);
		else if (!/^(\.DS_Store|Thumbs\.db|.*\.(log|tsbuildinfo|pyc))$/.test(name)) lasting.push(entry);
	}
	for (const folder of folders) lasting.push(...inspectFolder(join(path, folder)).precious);
	return { lasting, folders };
}

function busyReason(path: string, facts: FolderFacts, context: Context): string | undefined {
	if (context.open === undefined) return "can't tell whether a program is using it";
	if (context.open.some((folder) => isInside(folder, path))) return "in use by a running program";
	const git_ = lastGitActivity(path);
	const age = Date.now() - Math.max(facts.newest, git_);
	return age < context.days * 86_400_000 ? `changed in the last ${context.days} days` : undefined;
}

function lastGitActivity(path: string): number {
	const dir = git(path, "rev-parse", "--path-format=absolute", "--git-dir");
	if (dir.code !== 0) return 0;
	return Math.max(
		...["HEAD", "logs/HEAD"].map(
			(file) => statSync(join(dir.stdout.trim(), file), { throwIfNoEntry: false })?.mtimeMs ?? 0,
		),
	);
}

function scanBuildOutput(path: string, context: Context): void {
	for (const entry of ignoredFiles(path).folders) {
		const folder = join(path, entry).replace(/\/$/, "");
		const facts = inspectFolder(folder);
		if (facts.bytes === 0) continue;
		if (facts.precious.length > 0) {
			keep(context, "build output", folder, "holds files that can't be rebuilt", facts.precious);
			continue;
		}
		const busy = busyReason(folder, facts, context);
		if (busy) {
			keep(context, "build output", folder, busy);
			continue;
		}
		offer(
			context,
			{
				kind: "build output",
				name: folder,
				bytes: facts.bytes,
				why: `Ignored by git and unused for ${context.days} days.`,
				cost: rebuildable.get(basename(folder)) ?? "build again",
				remove: () => rmSync(folder, { recursive: true }),
			},
			String(facts.newest),
		);
	}
}

function scanBranches(gitDir: string, worktrees: Worktree[], target: string, context: Context): void {
	const inUse = new Set(worktrees.map((tree) => tree.branch));
	const list = git(gitDir, "for-each-ref", "--format=%(refname:short)%09%(objectname)", "refs/heads").stdout;
	for (const line of list.split("\n").filter(Boolean)) {
		const [name = "", head = ""] = line.split("\t");
		if (inUse.has(name) || protectedBranches.test(name) || target.endsWith(`/${name}`)) continue;
		const label = `${name} in ${gitDir.replace(/\/\.git$/, "")}`;
		const state = mergeState(gitDir, head, name, target);
		if (!state.merged) {
			keep(context, "branch", label, state.why);
			continue;
		}
		offer(
			context,
			{
				kind: "branch",
				name: label,
				bytes: 0,
				why: state.how,
				cost: `git branch ${name} ${head.slice(0, 12)} brings it back`,
				remove: () => {
					// Passing the expected commit makes git refuse if the branch moved in the meantime.
					const result = git(gitDir, "update-ref", "-d", `refs/heads/${name}`, head);
					if (result.code !== 0) throw new Error(result.stderr.trim());
				},
			},
			head,
		);
	}
}

function scanCaches(context: Context): void {
	const home = homedir();
	const caches: [string, string][] = [
		[".npm/_cacache", "npm downloads packages again"],
		[".cache/yarn", "Yarn downloads packages again"],
		[".cache/pip", "pip downloads packages again"],
		[".cache/uv", "uv downloads packages again"],
		[".cargo/registry/cache", "Cargo downloads crates again"],
		[".gradle/caches", "Gradle downloads and compiles again"],
		["Library/Caches/Homebrew", "Homebrew downloads again"],
		["Library/Caches/Yarn", "Yarn downloads packages again"],
		["Library/Developer/Xcode/DerivedData", "Xcode compiles and indexes again"],
	];
	for (const [path, cost] of caches) {
		const folder = join(home, path);
		if (!existsSync(folder) || isSymlink(folder)) continue;
		const { bytes, newest } = inspectFolder(folder);
		if (bytes === 0) continue;
		// A download in progress writes here all the time, so an hour is enough distance.
		if (Date.now() - newest < 3_600_000) {
			keep(context, "cache", folder, "used in the last hour");
			continue;
		}
		const why = "A package or build cache.";
		offer(
			context,
			{ kind: "cache", name: folder, bytes, why, cost, remove: () => rmSync(folder, { recursive: true }) },
			String(newest),
		);
	}
}

function scanContainers(context: Context): void {
	const list = run("docker", ["ps", "-a", "--filter", "status=exited", "--format", "{{json .}}", "--size"], {
		timeout: 20_000,
	});
	if (list.code !== 0) return;
	for (const line of list.stdout.split("\n").filter(Boolean)) {
		const container = JSON.parse(line) as { ID: string; Names: string; Status: string; Size: string };
		offer(
			context,
			{
				kind: "container",
				name: container.Names,
				bytes: 0,
				why: `Stopped (${container.Status}), ${container.Size}.`,
				cost: "files written inside the container are gone; volumes stay",
				remove: () => {
					const result = run("docker", ["rm", container.ID]);
					if (result.code !== 0) throw new Error(result.stderr.trim());
				},
			},
			container.ID,
		);
	}
}

function scanSimulators(context: Context): void {
	if (process.platform !== "darwin") return;
	const list = run("xcrun", ["simctl", "list", "devices", "unavailable", "-j"], { timeout: 30_000 });
	if (list.code !== 0) return;
	const { devices } = JSON.parse(list.stdout) as {
		devices: Record<string, { udid: string; name: string }[]>;
	};
	for (const device of Object.values(devices).flat()) {
		offer(
			context,
			{
				kind: "simulator",
				name: `${device.name} (${device.udid})`,
				bytes: 0,
				why: "Its system version is no longer installed, so it can't start.",
				cost: "apps and data inside it are gone",
				remove: () => {
					const result = run("xcrun", ["simctl", "delete", device.udid]);
					if (result.code !== 0) throw new Error(result.stderr.trim());
				},
			},
			device.udid,
		);
	}
}
