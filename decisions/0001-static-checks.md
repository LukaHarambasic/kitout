# 0001: Add static checks as goals instead of configuration

Status: accepted
Changes: static-checks/*, added
May break builds: yes
Why: A linter configuration means nothing in another language. A goal and a planted mistake do, and the proof stops an agent from claiming a check that does nothing.
Evidence: opinion. No eval has been run yet.
Considered: Shipping ready-made configuration per language. It would go stale and never fit an existing repository.
What to do: Build each check for your stack, or record why you skip it. Expect existing repositories to fail at first, and use the baseline from the ratchets check.
