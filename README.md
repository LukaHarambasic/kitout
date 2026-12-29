# kitout

Repository standards that your coding agent installs, adapts to the stack and explains.

Tell your agent:

> Set up this repository with `npx kitout`.

The agent sees a catalogue of modules, takes what fits, builds each check for the stack and writes down why.
The results are ordinary committed files, so colleagues and cloud agents get them without installing anything.
In a terminal, `npx kitout` shows a menu instead.

**Status:** release 1 is not on npm yet. Two modules had quick evals, without a
gain so far. Every rule counts as an opinion until numbers support it.

## Modules

| Module | Kind | For | Contents |
| --- | --- | --- | --- |
| `static-checks` | adapt | repository | Types, linting, architecture, dead code, duplication, ratchets |
| `ci-security` | adapt | repository | Secret scanning, workflow audits, pinned actions, advisories |
| `test-guards` | adapt | repository | No empty tests, no network, mutation tests, canaries |
| `agent-guardrails` | adapt | repository | One quality command, a gate before pull requests, lessons |
| `landing-work` | adapt | repository | How finished work reaches main, who does it, cleanup afterwards |
| `design-rules` | copy | repository | Colour roles, spacing, states and hierarchy |
| `copywriting` | copy | repository | Buttons, errors, empty states, words to avoid |
| `localization` | copy | repository | Strings, plurals, dates, layouts for longer text |
| `decision-rights` | copy | either | What an agent decides alone, reports or asks about |
| `favourite-skills` | link | either | Third-party skills, installed with `npx skills` |
| `plain-writing` | copy | you | Text that doesn't sound like AI |
| `artifact-style` | copy | you | How documents, pages, slides and charts look |
| `working-style` | copy | you | How an agent reports back and when it asks |
| `housekeeping` | run | you | Old worktrees, merged branches, build output, caches |
| `machine-tuning` | run | you | Faster builds and git, measured before and after |

- **Copy** modules are finished text. Edit what differs and record the reason.
- **Adapt** modules are goals. Each has a proof: a mistake to plant that the check has to catch.
- **Link** modules point to someone else's skill.
- **Run** modules are commands for your computer.

## Commands

| Command | What it does |
| --- | --- |
| `kitout list` | Modules, detected stacks and what is installed |
| `kitout add <module>` | Copies files, or prints the goals to build from. `--global` installs for you |
| `kitout record <module>` | Updates the lockfile. Refuses if a decision or its reason is missing |
| `kitout status` | Newer releases and local changes |
| `kitout diff <module>` | What changed, why, and what you decided here. `--apply` merges text |
| `kitout eval [module]` | Test cases with and without the module, after asking |
| `kitout suggest <text>` | Puts a tip into the inbox |
| `kitout export <module>` | A global module as text for a chat app |
| `kitout clean` | Reports leftovers on your computer. Deletes only what you confirm |
| `kitout tune` | Tries one setting on a real build and keeps it only if it's clearly faster |
| `kitout prompt update` | The text for a scheduled update task |

Every command works without prompts and takes `--json`. The CLI has no API key and calls no model. Only
`kitout eval` with `--level quick` or `full` does, through the agent you already have.

## What lands in a repository

```text
AGENTS.md                      a short marked section that points to the skills
.agents/skills/copywriting/    copy modules, installed as skills
.claude/skills/copywriting     a link to the folder above
.kitout/lock.json              written by the CLI
.kitout/decisions/<module>.md  what the agent built, changed or skipped, and why
```

## Updates

During setup, the agent asks whether it should check for updates regularly. If you agree, it creates a
scheduled task with its own scheduler. The task runs `kitout status`, ends quietly if nothing relevant changed,
and otherwise opens a pull request. It never merges.

Releases count up: 1, 2, 3. On npm, release 14 is `14.0.0`. [CHANGELOG.md](CHANGELOG.md) says what each one
changes, why, and what to do. Changes that can fail an existing build are marked and come first.

## Cleaning and tuning

`kitout clean` keeps every worktree with uncommitted or untracked files, with ignored files it can't rebuild
such as `.env`, with commits that exist nowhere else, or with recent activity. It recognises squash merges by
asking GitHub through `gh`. `--delete` needs `--confirmed`, and an item that changed since the report is kept.
On Windows it reports worktrees but offers none, because it can't tell which folders are in use.

## Contributing

- [AGENTS.md](AGENTS.md): how this repository works, for people and agents
- [evals/README.md](evals/README.md): how rules are tested
- [docs/security.md](docs/security.md): how every change to `main` is checked for malicious code and prompt
  injection, and how to report a problem
