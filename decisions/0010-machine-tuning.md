# 0010: Keep a setting only if it makes a real build faster

Status: accepted
Changes: machine-tuning/*, added
May break builds: no
Why: Advice on faster builds depends on the machine and the project, so most of it does nothing on yours.
Evidence: opinion. No eval has been run yet.
Considered: Applying a list of recommended settings at once. Nobody could tell which one helped.
What to do: Run kitout tune in a repository with a slow build and try one setting at a time.
