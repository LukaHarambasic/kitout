A passing test that checks nothing is worse than no test, because it earns trust. These guards make
sure that tests test and that checks check.

## no-empty-tests

Goal: a test without an assertion fails, and so does a skipped or focused test in CI.
Why: agents asked for tests produce tests that pass. Without this guard some of them can't fail.
Proof: add a test that calls the code and asserts nothing, and one that is skipped. Both must fail in CI.
Skip when: there are no tests yet. Add this with the first one.

Stack notes

- TypeScript: call `expect.hasAssertions()` before each test in a shared setup file, and refuse `.only` and `.skip` when `CI` is set.
- JavaScript: the same as for TypeScript.
- Rust: Rust can't detect it at runtime, so scan test functions for an assertion, a `Result` return or `should_panic`.
- Android: detekt has a rule for tests without assertions; for JUnit, scan the source.
- macOS: scan test functions for `#expect`, `#require` or `XCTAssert`.

## no-network

Goal: a test that contacts anything but this computer fails with a message that names the address.
Why: tests that depend on other services fail for reasons nobody caused, and can change real data.
Proof: add a test that requests a public address. It must fail, also when the computer is online.
Skip when: the suite's purpose is to test a live service. Keep that suite separate.

Stack notes

- TypeScript: wrap `fetch` in the setup file and allow only loopback addresses. Run without `.env` and with empty API keys.
- JavaScript: the same as for TypeScript.
- Rust: hide network access behind a trait, and run the suite in CI without network where the runner allows it.
- Android: MockWebServer, and a rule that refuses other hosts.
- macOS: a `URLProtocol` subclass that refuses everything but registered stubs.

## mutation-tests

Goal: breaking an important line on purpose turns at least one test red. A list names the line, the change and the test that has to fail.
Why: coverage shows which lines ran, not whether a test would notice a mistake.
Proof: remove the assertion that protects one listed mutation. The mutation run must report the survivor.
Skip when: the code has no logic worth protecting yet.

Stack notes

- TypeScript: a small script with a hand-picked list is faster and clearer than mutating everything. Run it weekly.
- JavaScript: the same as for TypeScript.
- Rust: cargo-mutants, limited to changed files in pull requests.
- Android: Pitest for JVM modules.
- macOS: Muter.

## rule-canaries

Goal: every custom check has a canary: a mistake that is planted in a throwaway copy and has to be reported. The unchanged copy has to pass.
Why: a check that silently stopped working looks exactly like clean code.
Proof: make one check always succeed. Its canary must fail.
Skip when: the repository has no checks of its own and only runs standard tools with standard settings.

Stack notes

- Any: `npx kitout probe` plants the mistakes listed in `.kitout/probes.json` in throwaway copies and tells a real catch from an unrelated failure. Run canaries when a check or its configuration changes, and once a week.
