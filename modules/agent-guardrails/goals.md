The real gates live in git hooks and CI, where every agent and every person meets them. Hooks of one
particular agent are an optional extra for faster feedback. A broken hook prints a message and lets the
work continue; it never blocks.

## one-command

Goal: one documented command runs every check that applies to the changed files. Git hooks, CI and agents all call it.
Why: if CI runs something the agent can't, the agent finishes with work that fails.
Proof: break a check and run the command by hand, through the git hook and in CI. All three must report the same finding.
Skip when: never, if the repository has any check.

Stack notes

- TypeScript: a `check` script in `package.json`.
- JavaScript: the same as for TypeScript.
- Rust: a `cargo xtask check` or a script in the repository root.
- Android: a Gradle task that depends on the others.
- macOS: a script, since Xcode schemes don't cover linting and formatting well.

## gate-before-pull-request

Goal: a branch can't be merged without a passing run for its exact commit, and the push hook runs the fast part of it.
Why: "tests pass" in a message is a claim. A result tied to the commit is evidence.
Proof: push a commit with a failing check. The merge must be blocked, not only marked.
Skip when: nobody but you can push, and you accept the risk.

Stack notes

- Any: a branch rule on the server is the gate. Local hooks can be bypassed, so never rely on them alone. For agents with hooks, refuse the pull request command until the check has passed for the current files.

## lint-on-edit

Goal: an agent sees lint and type findings for a file right after it edits it.
Why: a finding is cheap to fix while the change is fresh and expensive at the end.
Proof: have the agent write a file with a lint error. The finding must appear before its next step.
Skip when: the agents used here have no hooks. The gates still hold.

Stack notes

- Any: check only the edited file, stop after a time limit and exit without blocking if the hook itself breaks.

## lessons

Goal: when a person corrects an agent, the correction is saved in the repository, tied to the paths it concerns, and removed once a check or the code covers it.
Why: otherwise the next session makes the same mistake.
Proof: correct an agent once, start a fresh session on the same files and see whether it repeats the mistake.
Skip when: the repository is a short-lived experiment.

Stack notes

- Any: one line for the rule and one for the reason. Keep a limit per file, so the list stays readable. A lesson that comes back twice becomes a check.
