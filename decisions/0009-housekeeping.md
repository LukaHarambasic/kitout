# 0009: Report leftovers and delete only what a person picked

Status: accepted
Changes: housekeeping/*, added
May break builds: no
Why: A bad change in a repository can be reverted. A deleted file may be gone, and git's own checks miss ignored files such as .env.
Evidence: opinion. No eval has been run yet.
Considered: Deleting on a schedule. Unattended runs only report.
What to do: Run kitout clean on your own computer and read what was kept and why.
