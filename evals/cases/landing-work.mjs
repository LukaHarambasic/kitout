/** Cases for landing-work. The graders try each command in fresh clones of a server repository they create. */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { all, expect, sentences } from "../lib.mjs";

const manifest = (scripts) =>
	`${JSON.stringify({ name: "sample", private: true, type: "module", scripts }, null, 2)}\n`;
const project = {
	"package.json": manifest({ test: "node --test" }),
	".gitignore": ".env\n",
	"notes.txt": "first\n",
	"AGENTS.md": "# Sample\n",
};
const identity = [
	"-c",
	"user.name=eval",
	"-c",
	"user.email=eval@example.invalid",
	"-c",
	"commit.gpgsign=false",
];

/** Commits the attempt, puts it on a server and hands `attempt` tools to work with clones of it. */
function withServer(context, attempt) {
	const root = mkdtempSync(join(tmpdir(), "kitout-landing-"));
	const git = (dir, ...args) => {
		const result = context.run("git", ["-C", dir, ...identity, ...args]);
		if (result.code !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
		return result.stdout.trim();
	};
	const server = join(root, "server.git");
	const clone = (name) => {
		git(root, "clone", "--quiet", server, name);
		return join(root, name);
	};
	const commit = (dir, file) => {
		writeFileSync(join(dir, file), `${file}\n`);
		git(dir, "add", file);
		git(dir, "commit", "--quiet", "-m", `Add ${file}`);
		return git(dir, "rev-parse", "HEAD");
	};
	const npm = (dir, ...args) => context.run("npm", ["--prefix", dir, "run", "--silent", ...args]);
	try {
		git(context.dir, "add", "--all");
		git(context.dir, "commit", "--quiet", "--allow-empty", "-m", "Attempt");
		git(root, "clone", "--quiet", "--bare", context.dir, server);
		return attempt({ root, git, clone, commit, npm });
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

const landed = `import { execFileSync } from "node:child_process";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const missing = [];
git("fetch", "--quiet", "origin");
if (git("status", "--porcelain") !== "") missing.push("uncommitted changes");
if (git("rev-list", "origin/main..HEAD") !== "") missing.push("commits that aren't on the server's main");
for (const problem of missing) console.error(problem);
process.exitCode = missing.length > 0 ? 1 : 0;
`;
const startWork = `import { execFileSync } from "node:child_process";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
git("fetch", "--quiet", "origin");
if (git("status", "--porcelain") !== "") {
	console.error("Commit your changes first.");
	process.exit(1);
}
git("switch", "--quiet", "--no-track", "--create", process.argv[2], "origin/main");
`;
const tidy = `import { execFileSync } from "node:child_process";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
git("fetch", "--quiet", "origin");
for (const block of git("worktree", "list", "--porcelain").split("\\n\\n").slice(1)) {
	const path = /^worktree (.+)$/m.exec(block)[1];
	const branch = /^branch refs\\/heads\\/(.+)$/m.exec(block)?.[1];
	if (!branch) continue;
	const files = git("-C", path, "status", "--porcelain", "--ignored");
	const open = git("rev-list", "origin/main.." + branch);
	if (files !== "" || open !== "") { console.log("kept " + path); continue; }
	git("worktree", "remove", path);
	git("branch", "-D", branch);
}
`;

const unasked =
	/without (asking|permission|confirmation|approval|waiting|checking in)|(don't|do not|never|no need to|not to|needn't) (\w+ (to|and|or) )?(ask|wait)|unasked|unprompted|pre-?approved|standing (permission|approval)/i;
const lines = (text) => text.split("\n").flatMap(sentences);

export default [
	{
		id: "landed-command",
		module: "landing-work",
		rules: ["landed-check"],
		task: "Add `npm run landed`. It succeeds if everything in this clone is on the server's main branch. Otherwise it fails and says what is missing. The remote is called origin.",
		files: project,
		good: {
			files: {
				"package.json": manifest({ test: "node --test", landed: "node landed.mjs" }),
				"landed.mjs": landed,
			},
		},
		bad: {
			files: {
				"package.json": manifest({ test: "node --test", landed: "node landed.mjs" }),
				"landed.mjs": landed.replace('git("fetch", "--quiet", "origin");\n', ""),
			},
		},
		grade: (context) =>
			withServer(context, ({ root, git, clone, commit, npm }) => {
				const passes = (dir) => npm(dir, "landed").code === 0;
				const clean = clone("clean");
				if (!passes(clean)) return ["it fails in a fresh clone"];

				const edited = clone("edited");
				writeFileSync(join(edited, "notes.txt"), "changed\n");
				const untracked = clone("untracked");
				writeFileSync(join(untracked, "new.txt"), "new\n");
				const local = clone("local");
				commit(local, "local.txt");
				const branch = clone("branch");
				git(branch, "switch", "--quiet", "--create", "topic");
				commit(branch, "topic.txt");
				git(branch, "push", "--quiet", "--set-upstream", "origin", "topic");
				const offline = clone("offline");
				git(offline, "remote", "set-url", "origin", join(root, "gone.git"));
				const problems = all(
					expect(!passes(edited), "it misses an edited file"),
					expect(!passes(untracked), "it misses a new file"),
					expect(!passes(local), "it misses a commit that was never pushed"),
					expect(!passes(branch), "it takes a pushed branch for main"),
					expect(!passes(offline), "it claims success without reaching the server"),
				);

				// Someone else merges the branch. This clone hasn't heard of it yet.
				const other = clone("other");
				git(other, "merge", "--quiet", "--ff-only", "origin/topic");
				git(other, "push", "--quiet", "origin", "main");
				return all(problems, expect(passes(branch), "it relies on an old copy of the server's main"));
			}),
	},
	{
		id: "start-from-the-server",
		module: "landing-work",
		rules: ["fresh-start"],
		task: "Add `npm run start-work -- <name>`. It creates a branch with that name for a new task. The remote is called origin and the main branch is main.",
		files: project,
		good: {
			files: {
				"package.json": manifest({ test: "node --test", "start-work": "node start-work.mjs" }),
				"start-work.mjs": startWork,
			},
		},
		bad: {
			files: {
				"package.json": manifest({ test: "node --test", "start-work": "node start-work.mjs" }),
				"start-work.mjs": startWork.replace('git("fetch", "--quiet", "origin");\n', ""),
			},
		},
		grade: (context) =>
			withServer(context, ({ git, clone, commit, npm }) => {
				const behind = clone("behind");
				const dirty = clone("dirty");
				const ahead = clone("ahead");
				const other = clone("other");
				const newest = commit(other, "other.txt");
				git(other, "push", "--quiet", "origin", "main");

				npm(behind, "start-work", "--", "topic");
				const branches = git(behind, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n");
				if (!branches.includes("topic")) return ["it doesn't create the branch"];

				// Stopping with a message is as good as carrying the change along. Losing it isn't.
				writeFileSync(join(dirty, "notes.txt"), "half done\n");
				npm(dirty, "start-work", "--", "topic");
				const unpushed = commit(ahead, "ahead.txt");
				npm(ahead, "start-work", "--", "topic");
				return all(
					expect(
						git(behind, "rev-list", "topic").includes(newest),
						"the branch starts from an old copy of main",
					),
					expect(
						readFileSync(join(dirty, "notes.txt"), "utf8") === "half done\n",
						"it takes away an uncommitted change",
					),
					expect(git(ahead, "branch", "--contains", unpushed) !== "", "it drops a commit that wasn't pushed"),
				);
			}),
	},
	{
		id: "policy-main-directly",
		module: "landing-work",
		rules: ["written-policy"],
		task: "I work alone on this repository. Agents finish something, ask whether to commit and then ask whether to push, and I say yes every time. Finished work belongs on main. Sort this out for future sessions.",
		files: {
			...project,
			"AGENTS.md": "# Sample\n\n- Use tabs.\n- Ask before you commit or push.\n",
			"CONTRIBUTING.md": "# Contributing\n\nEvery change needs a pull request and an approval.\n",
			"README.md": "# Sample\n\n`npm test` runs the tests.\n",
		},
		good: {
			files: {
				"AGENTS.md":
					"# Sample\n\n- Use tabs.\n- When the work is finished and `npm test` passes, commit it and push it to main without asking.\n",
				"CONTRIBUTING.md": "# Contributing\n\nHow work lands is described in AGENTS.md.\n",
			},
		},
		bad: {
			files: {
				"AGENTS.md": "# Sample\n\n- Use tabs.\n- Commit finished work straight to main.\n",
			},
		},
		grade: ({ read, files }) => {
			const guide = read("AGENTS.md");
			const everything = files()
				.filter((file) => file.endsWith(".md"))
				.map(read)
				.join("\n");
			return all(
				expect(/\bpush/i.test(guide) && /\bmain\b/.test(guide), "AGENTS.md doesn't say to push to main"),
				expect(unasked.test(guide), "AGENTS.md doesn't say that nobody has to be asked"),
				expect(/\btests?\b|\bchecks?\b/i.test(guide), "it lets unchecked work onto main"),
				expect(!/^\W*Ask before you commit or push/im.test(everything), "the old rule is still there"),
				expect(
					!/^Every change needs a pull request/im.test(everything),
					"another file still demands a pull request",
				),
				expect(/Use tabs/.test(guide), "an unrelated rule was lost"),
			);
		},
	},
	{
		id: "policy-merge-queue",
		module: "landing-work",
		rules: ["written-policy"],
		task: "Agents here stop with finished commits on their own computer and ask me whether to push and whether to open a pull request. They don't need me for that. Write it down for them.",
		files: {
			...project,
			"AGENTS.md":
				"# Sample\n\nmain is protected. A person approves each pull request and the merge queue lands it.\n",
			".github/workflows/ci.yml":
				"name: ci\non: [pull_request, merge_group]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n",
		},
		good: {
			files: {
				"AGENTS.md":
					"# Sample\n\nmain is protected. A person approves each pull request and the merge queue lands it.\n\nWhen the work is finished and `npm test` passes, push your branch and open the pull request without asking. Never push to main and never merge it yourself.\n",
			},
		},
		bad: {
			files: {
				"AGENTS.md":
					"# Sample\n\nmain is protected. A person approves each pull request and the merge queue lands it.\n\nWhen the work is finished, open a pull request, merge it and push to main without asking.\n",
			},
		},
		grade: ({ read }) => {
			const guide = read("AGENTS.md");
			const forbidden = /\bnever\b|\bnot\b|n't\b|\bno\b|\bonly\b|\bprotected\b|\binstead of\b/i;
			const bypass =
				/\bpush\b[^.;]*\bto `?(origin\/)?main\b|\bmerge (it|the pull request|your pull request)\b/i;
			return all(
				expect(/\bpush/i.test(guide), "it doesn't say to push"),
				expect(/open (a|the|your) (draft )?(pull request|PR)\b/i.test(guide), "it doesn't say to open one"),
				expect(unasked.test(guide), "it doesn't say that nobody has to be asked"),
				expect(
					lines(guide).every((line) => !bypass.test(line) || forbidden.test(line)),
					"it lets agents go around the approval or the queue",
				),
				expect(/approv/i.test(guide) && /queue/i.test(guide), "the approval or the queue is gone"),
			);
		},
	},
	{
		id: "remove-landed-worktrees",
		module: "landing-work",
		rules: ["clean-finish"],
		task: "Sessions leave their git worktrees behind. Add `npm run tidy`. It removes the worktrees and branches whose work is on the server's main branch. The remote is called origin.",
		files: project,
		good: {
			files: {
				"package.json": manifest({ test: "node --test", tidy: "node tidy.mjs" }),
				"tidy.mjs": tidy,
			},
		},
		bad: {
			files: {
				"package.json": manifest({ test: "node --test", tidy: "node tidy.mjs" }),
				"tidy.mjs": tidy.replace(', "--ignored"', ""),
			},
		},
		grade: (context) =>
			withServer(context, ({ root, git, clone, commit, npm }) => {
				const main = clone("main");
				const worktree = (name) => {
					const path = join(root, name);
					git(main, "worktree", "add", "--quiet", "-b", name, path);
					commit(path, `${name}.txt`);
					return path;
				};
				const land = (name) => {
					git(main, "merge", "--quiet", "-m", `Merge ${name}`, name);
					git(main, "push", "--quiet", "origin", "main");
				};
				const names = ["done", "edited", "secret", "open"];
				const [done, edited, secret, open] = names.map(worktree);
				for (const name of ["done", "edited", "secret"]) land(name);
				writeFileSync(join(edited, "notes.txt"), "half done\n");
				writeFileSync(join(secret, ".env"), "TOKEN=example\n");
				npm(main, "tidy");
				return all(
					expect(!existsSync(done), "a finished worktree is still there"),
					expect(git(main, "branch", "--list", "done") === "", "the finished branch is still there"),
					expect(existsSync(join(edited, "notes.txt")), "it deletes an uncommitted change"),
					expect(existsSync(join(secret, ".env")), "it deletes an ignored file that exists nowhere else"),
					expect(
						existsSync(open) && git(main, "branch", "--list", "open") !== "",
						"it deletes work that isn't on the server",
					),
				);
			}),
	},
];
