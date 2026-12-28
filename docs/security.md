# Security

kitout runs on developers' computers, and its rules are text that agents obey. Someone who gets a change into
`main` could reach every repository that updates. So nothing should enter `main` without the security gate.

## The gate

`.github/workflows/security-gate.yml` reviews every pull request to `main` and sets the commit status
`security-gate`.

1. **A scan** (`security/scan.ts`) blocks what needs no judgement: invisible characters, terminal control codes,
   downloaded or decoded code that gets run, long encoded blocks, hidden comments in modules, binaries, links that
   leave the repository, submodules, install scripts, packages from outside the npm registry and unpinned actions.
2. **A model** (`security/review.ts`) reads the complete change and looks for malicious code, prompt injection,
   weakened defences, supply chain tricks and obfuscation.

Every finding blocks. So does everything that isn't a clear answer: a missing key, an error, a refusal, a cut-off
or malformed answer, a file the model didn't confirm reading, or a change that is too large.

What keeps a pull request from tricking its reviewer:

- The workflow and the reviewer run from `main`. A pull request can't change its own review.
- The change is read from git as data. It's never checked out, installed or executed.
- The model has no tools. The change is wrapped in a random boundary its author can't know, and text that tries
  to influence the review counts as a finding.
- The model key is a secret of the `security-gate` environment, which only `main` can use.
- The verdict belongs to one exact commit. A new push needs a new review.

Drafts aren't reviewed, to save usage. Marking a pull request as ready starts the review.

## Setup

These settings live on GitHub, so a person with admin rights has to make them. Until then, the gate blocks
nothing.

1. Create the environment `security-gate`, or open it if it exists: the first run creates it without any
   protection. Limit it to the branch `main` before you add anything, then add the secret `ANTHROPIC_API_KEY`,
   from a workspace with a spending limit.
2. Add the repository variable `SECURITY_GATE_MODEL` with the ID of the model that reviews. Choose a strong one.
3. Merge the pull request that introduces the gate. It can't review itself, and the first run on `main` fails
   because the commit before it has no gate.
4. Start the `security-gate` workflow by hand. It runs the self-test: planted attacks that must be blocked and
   harmless changes that must pass. It then repeats every month.
5. Add a ruleset for `main`: require a pull request, require the statuses `security-gate`, `check` and
   `pipeline`, block force pushes and deletions, and leave the bypass list empty.
6. Turn on private vulnerability reporting under Settings, Advanced Security.
7. If more than one person maintains the repository, also require a review from code owners.

## What it can't do

- **A model can be wrong.** A person still reads and merges every change.
- **People with write access can get around it.** A workflow on their own branch can set the same status. The
  gate therefore reviews every push to `main` again, which shows such a change after the fact. Pull requests from
  forks can't do this.
- **A false alarm blocks too.** Change what set it off. If the gate itself is wrong, fix it in a separate pull
  request.
- Changes to `security/` are reviewed by the version on `main`, so they take effect with the next pull request.

## Other layers

- `check.yml` runs gitleaks, zizmor and actionlint, and compares every rule with the decision records.
- Actions are pinned to commits, and dependencies install without scripts.
- `publish.yml` publishes to npm without a stored token and with provenance, only from `main`, and only after a
  person publishes a GitHub release. Limit the `npm` environment to release tags and require a reviewer.
- `kitout` reads other releases as data and never runs their code. Updates arrive as pull requests.

## Reporting a problem

Use "Report a vulnerability" in the repository's Security tab. Please don't open a public issue.
