# Changelog

Releases count up: 1, 2, 3. On npm, release 14 is 14.0.0.

## 1

### static-checks

- whole module, added. **May break builds.** A linter configuration means nothing in another language. A goal and a planted mistake do, and the proof stops an agent from claiming a check that does nothing.
  What to do: Build each check for your stack, or record why you skip it. Expect existing repositories to fail at first, and use the baseline from the ratchets check. (decision 0001)

### ci-security

- whole module, added. **May break builds.** A workflow holds more access than most code and gets less review. Instruction files deserve the same care, because agents act on them.
  What to do: Build the checks that match your CI. Never treat these rules as candidates for automatic removal. (decision 0002)

### test-guards

- whole module, added. **May break builds.** Agents asked for tests write tests that pass. Without guards, some of them can't fail.
  What to do: Start with empty tests and network access. Add mutation tests once there is logic worth protecting. (decision 0003)

### agent-guardrails

- whole module, added. **May break builds.** Hooks of one agent don't work in another, and local hooks can be bypassed.
  What to do: Set up one command and a server-side gate first. Add hooks for the agents you use if you want faster feedback. (decision 0004)

### design-rules

- whole module, added. Agents pick a plausible colour or distance each time. Naming the concept makes them look for the repository's value.
  What to do: Keep the rules that match your design system and record what you change. (decision 0005)

### copywriting

- whole module, added. Interface text by agents tends to be polite, long and vague, most of all in errors and confirmations.
  What to do: Add your own terms to the installed copy and record them. (decision 0006)

### localization

- whole module, added. The mistakes only show up in languages the author can't read, so they get past review.
  What to do: Skip it if the product has one language and will stay that way. (decision 0007)

### favourite-skills

- whole module, added. Their licences and updates stay with their authors, and npx skills already installs them well.
  What to do: Read each skill before you install it. Leave out what you don't need. (decision 0008)

### housekeeping

- whole module, added. A bad change in a repository can be reverted. A deleted file may be gone, and git's own checks miss ignored files such as .env.
  What to do: Run kitout clean on your own computer and read what was kept and why. (decision 0009)

### machine-tuning

- whole module, added. Advice on faster builds depends on the machine and the project, so most of it does nothing on yours.
  What to do: Run kitout tune in a repository with a slow build and try one setting at a time. (decision 0010)

### decision-rights

- whole module, added. Agents ask about details nobody cares about and decide things quietly that nobody would have trusted them with.
  What to do: Move the lines to where you draw them and record the reason. (decision 0011)

### plain-writing

- whole module, added. Readers stop reading when a text sounds generated, even if the content is right.
  What to do: Install it for yourself with --global and put samples of your own writing into ~/.kitout/style. (decision 0012)

### artifact-style

- whole module, added. Pages made by agents share one look: gradients, cards and icons where a heading would do.
  What to do: Install it for yourself with --global and keep your colours and fonts in ~/.kitout/style. (decision 0013)

### working-style

- whole module, added. A report that retells every step hides whether the work is finished.
  What to do: Install it for yourself with --global. (decision 0014)
