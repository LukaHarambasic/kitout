# 0017: Point rule canaries to kitout probe

Status: accepted
Changes: test-guards/rule-canaries, notes
May break builds: no
Why: Planting a mistake by hand goes wrong quietly. The check may fail for another reason, such as a formatting error in the planted code, and that looks like a catch.
Evidence: opinion. No eval has been run. In one trial on a repository with strict checks, several hand-made mistakes were caught only by accident, and most of the mistakes that did test something got through.
Considered: Keeping the advice to use a temporary worktree. It shares branches and settings with the original, and every repository would write the same script again.
What to do: Move your planted mistakes to .kitout/probes.json if you like. Canaries you already have can stay.
