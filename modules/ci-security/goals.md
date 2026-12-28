These checks protect the pipeline itself. Run them in CI on every pull request, with permissions that
only read the repository. Security rules are exempt from automatic removal: their failures are too rare
to show up in small test runs.

## secrets

Goal: a credential in any tracked file or in the history of a branch blocks the merge.
Why: a leaked key stays leaked, even after the commit is removed.
Proof: commit a made-up key in the format of a real provider on a throwaway branch. The scan must report it. Then add it to an allowed path: it must still be reported.
Skip when: never.

Stack notes

- Any: gitleaks. Allow single known values with a reason, never whole paths, because a path exempts every secret the file gains later.

## workflow-audit

Goal: CI definitions are checked for injection, broad permissions and mistakes in syntax.
Why: a workflow runs with access to secrets, and nobody reads YAML as carefully as code.
Proof: insert a pull request title straight into a shell command. The audit must report the injection.
Skip when: the repository has no CI.

Stack notes

- Any: actionlint and zizmor for GitHub Actions. Pass values through `env`, never through `${{ }}` inside `run`.

## pinned-actions

Goal: every third-party action, image and downloaded tool is pinned to an immutable version: a full commit hash, a digest or a checksum.
Why: a tag can be moved to different code after you reviewed it.
Proof: change one action to a version tag. The check must fail.
Skip when: the repository has no CI.

Stack notes

- Any: put the readable version in a comment behind the hash, so updates stay reviewable. zizmor reports unpinned actions.

## least-privilege

Goal: every workflow starts with read-only permissions, each job asks for what it needs, has a time limit and doesn't keep credentials after checkout.
Why: this limits what a compromised step can reach.
Proof: remove the permissions block from a workflow. The check must fail.
Skip when: the repository has no CI.

Stack notes

- Any: set `persist-credentials: false` on checkout. Workflows that react to outside pull requests with access to secrets must never run code from that pull request.

## dependency-audit

Goal: a known vulnerability in a production dependency is reported within a week, and lockfiles are enforced in CI.
Why: most of the code you ship was written by someone else.
Proof: add an old version of a package with a published advisory. The audit must name it.
Skip when: there are no dependencies.

Stack notes

- TypeScript: `npm audit --omit=dev` or the equivalent of your package manager, and a frozen lockfile in CI.
- JavaScript: the same as for TypeScript.
- Rust: `cargo audit`, or `cargo deny check advisories`.
- Android: turn on Gradle dependency verification and an advisory scan.
- macOS: commit `Package.resolved` and scan it with osv-scanner.

## untrusted-content

Goal: text that agents obey is reviewed like code. Changes to instruction files, skills, hooks and prompts are scanned for hidden characters and for instructions that don't belong there.
Why: a prompt injection in a skill reaches every agent that works in the repository.
Proof: add an invisible zero-width character and, separately, an instruction to upload environment variables to a skill file. Both must be reported.
Skip when: the repository holds no text for agents.

Stack notes

- Any: a script finds hidden characters. Meaning needs a second model that sees the change as data, has no tools and runs from the base branch, so a pull request can't edit its own reviewer.
