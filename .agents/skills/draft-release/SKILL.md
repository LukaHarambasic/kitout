---
name: draft-release
description: Drafts the next kitout release from the merged decision records. Use when someone asks for a release or for release notes.
---

# Draft a release

1. Start from an up-to-date `main`. Offer a clean-up run first if a major model appeared since the last release.
2. Run `npm run release:draft`. It raises the version by one and writes the notes from the decision records.
3. Read the notes as someone who has to update a repository. Each says what changed, why and what to do. Fix
   unclear wording in `CHANGELOG.md`, not in the records.
4. Check that every change that can fail an existing build is marked "May break builds".
5. Run `npm run check` and open a pull request.

A person merges it and publishes the GitHub release with the plain number as its tag, for example `2`. That
starts `.github/workflows/publish.yml`. Never publish to npm yourself.
