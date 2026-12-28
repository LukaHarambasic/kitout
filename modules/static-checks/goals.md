Every check runs from one command that people, git hooks, CI and agents share, and it fails with a
non-zero exit code. A check that only warns doesn't count. If the repository already breaks a check,
record today's violations as a baseline (see ratchets) instead of loosening the check.

## types

Goal: the compiler runs over every source file with its strict options on, and any warning fails.
Why: agents write code that looks right and doesn't hold. The compiler finds it for free.
Proof: read an array element by index and use it without handling the missing case, or the closest mistake the language's strict mode catches. Also put a type error into a file outside the main source folder, such as a script. Both must fail.
Skip when: the repository holds no typed code.

Stack notes

- TypeScript: `strict` plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters` and `allowUnreachableCode: false`. TypeScript's globs skip folders that start with a dot, so include those by name.
- JavaScript: `checkJs` with the same flags works without converting files. Start with the files that change most.
- Nuxt: `.vue` files need `vue-tsc`; plain `tsc` skips them without saying so.
- TanStack: check the generated route tree too, since a stale one hides broken links.
- Rust: `[lints.rust]` with `warnings = "deny"` and `unsafe_code = "forbid"`, unless the crate needs unsafe code.
- Android: `allWarningsAsErrors` in the Kotlin compiler options.
- macOS: Swift 6 language mode with complete concurrency checking, and warnings treated as errors.

## lint

Goal: one formatter and one strict linter cover every source file, and every disabled rule carries a reason next to it.
Why: a rule switched off without a reason can't be reviewed later, and formatting debates cost attention.
Proof: add a badly formatted line and a promise, result or error that is ignored. Both must be reported.
Skip when: never. Every stack has a formatter.

Stack notes

- TypeScript: Biome for formatting and general rules, oxlint with type information for floating promises and exhaustive switches.
- JavaScript: Biome alone is enough.
- Tailwind: sort classes automatically and refuse arbitrary values, so spacing stays on the scale.
- Rust: `cargo fmt --check` and Clippy with `-D warnings`. Add the pedantic group and switch off single rules with a reason.
- Android: ktlint for format, detekt for code, Android Lint with `warningsAsErrors`.
- macOS: swift-format for format, SwiftLint in strict mode for code.

## architecture

Goal: the allowed directions between parts of the code are written down as rules, and a forbidden import or a cycle fails with a message that says what to do instead.
Why: agents copy the nearest pattern. One wrong import becomes ten.
Proof: import something from the interface layer into shared logic, or create an import cycle. The check must name both files.
Skip when: the code base is one small package without layers.

Stack notes

- TypeScript: dependency-cruiser. Start with no cycles, shared code never imports interface code, and production code never imports a development dependency.
- JavaScript: dependency-cruiser works the same way.
- Rust: put boundaries into separate crates, and use cargo-deny to ban crates.
- Android: Gradle modules for the big boundaries, Konsist for rules inside a module.
- macOS: Swift package targets, since a target can only import what it declares.

## dead-code

Goal: unused functions, files and dependencies fail the build.
Why: agents replace code and leave the old version behind. The next agent then reads and extends it.
Proof: add an unused function and an unused dependency. Both must be reported.
Skip when: the repository is a published library and the finding is public API.

Stack notes

- TypeScript: Knip with every issue type set to error. A second pass in production mode finds code that only tests use.
- JavaScript: Knip as well.
- Rust: `dead_code = "deny"`, and cargo-machete for dependencies.
- Android: Android Lint's unused resources, and the dependency-analysis Gradle plugin.
- macOS: Periphery.

## duplication

Goal: a copied block above a small size fails, with a message that asks to extract the shared code.
Why: agents write a new helper more readily than they search for the existing one.
Proof: copy a function of about fifteen lines into another file. The check must name both places. Then point the check at an empty folder: it must fail instead of reporting a clean result.
Skip when: most of the code is generated.

Stack notes

- Any: jscpd reads most languages. Exclude generated files by path, not by raising the limit.

## ratchets

Goal: existing violations are counted per file in a committed baseline. A higher count fails. A lower count also fails until the new number is saved.
Why: strict checks on an old code base only survive if today's problems don't block everyone, and improvements are only safe once they're locked in.
Proof: add one more violation to a file in the baseline, then remove one. Both must fail, the second with the command that updates the baseline.
Skip when: every check passes without a baseline.

Stack notes

- Any: count per file, not per repository, or one cleanup pays for new problems elsewhere. Refuse to count when a tool says it cut off its output.

## no-loosening

Goal: a change that makes a check easier fails, unless a person approved it. This covers new suppressions, disabled rules, raised limits, ignored paths, skipped tests and swallowed exit codes.
Why: the quickest way for an agent to pass a check is to weaken it.
Proof: add a suppression comment in one commit and append `|| true` to a check command in another. Both must fail.
Skip when: never, if any other check in this module is active.

Stack notes

- Any: compare with the base branch instead of the working copy, and run the comparison with the base branch's version of the script.
- TypeScript: watch for `@ts-ignore`, `@ts-expect-error`, `as any`, `as unknown as`, `biome-ignore` and `oxlint-disable`.
- Rust: watch for `#[allow(`, and for `#[expect(` without a reason.
- Android: watch for `@Suppress` and `tools:ignore`.
- macOS: watch for `swiftlint:disable` and `@unchecked Sendable`.
