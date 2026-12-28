# 0003: Add guards for tests and for the checks themselves

Status: accepted
Changes: test-guards/*, added
May break builds: yes
Why: Agents asked for tests write tests that pass. Without guards, some of them can't fail.
Evidence: opinion. No eval has been run yet.
Considered: A coverage threshold. It measures which lines ran, not whether a test would notice a mistake.
What to do: Start with empty tests and network access. Add mutation tests once there is logic worth protecting.
