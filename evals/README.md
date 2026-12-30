# kitout-evals

Test cases that show whether a kitout rule makes agents do better work. Rules that sound sensible often do
nothing, so no module ships without cases.

## Two levels

| Level | Question | Cost |
| --- | --- | --- |
| `kitout eval` (proofs) | Does each grader accept the good answer, and reject the planted mistake and an untouched repository? | Free, no model |
| `kitout eval <module> --level quick` | A first impression: 3 cases, one run per side | Model usage |
| `kitout eval <module> --level full` | A verdict: all cases, 5 runs per side | Model usage |

Agent evals give the same task to a fresh agent with and without the module. They never start without `--yes`,
which needs an explicit yes from the person who pays. Useful options:

- `--rule <id>`: keep the module and take out one rule
- `--budget <dollars>`: stop before the next case once this much is spent. Works with agents that report costs
- `--agent claude|codex`, `--model <name>`, or `--agent-command <command>` for any other agent. It gets the task
  on standard input and answers on standard output

The verdict is the 95% interval of the difference in pass rates. If it includes zero, the verdict is "unclear",
and unclear means no. With 25 runs per side, a jump of 35 points usually shows up and a gain of 5 doesn't.
A result for one model says little about another.

Runs that break off, for example on an expired login, count for neither side. If the first run breaks off, or one
side has no completed run, there is no result: the eval shows the agent's own message, saves no result file and
exits with an error.

## Running in containers

Without a container, the agent runs commands in temporary folders on your computer. For cases from outside, or
for other agents, export the cases as [Harbor](https://github.com/harbor-framework/harbor) tasks from a clone of
the kitout repository:

```bash
node scripts/export-harbor.ts copywriting /tmp/copywriting
```

This writes `with/` and `without/`. Run both with the same agent and model, several times per task, and compare
the rewards. Give the containers no secret beyond a model key with a spending limit. Cases that need macOS
don't run in Linux containers.

## Writing a case

A case is an object in `cases/<module>.mjs`:

- `id`, `module`, and `rules`: the rules or checks it is about
- `task`: what the agent is asked. It must not mention the rule
- `files`: the starting repository, as small as possible
- `good` and `bad`: files and a reply that must pass and must fail
- `grade`: returns what is wrong; an empty list passes. Test the result, not one way of getting there
- `judge`, optional: one sentence about what a second model should compare when code can't judge

Order the file so that the first three cases, which a quick eval uses, are the ones worth measuring. Easy cases
that every agent passes stay further down, as a guard against regressions.

Before you commit a case, try to fool its grader with a wrong answer that looks right, and with a right answer that
is built differently. `npm run proofs` checks only the two answers in the case. Cases in `held-out/` stay out of sight of whoever writes the rules.

## Results

Commit results to `results/`, whatever they say. Each file holds the agent, model, date and kit release. So far there
are only quick runs, which are too small for a verdict.
