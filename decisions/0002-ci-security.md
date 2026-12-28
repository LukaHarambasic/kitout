# 0002: Add checks for the pipeline and for text that agents obey

Status: accepted
Changes: ci-security/*, added
May break builds: yes
Why: A workflow holds more access than most code and gets less review. Instruction files deserve the same care, because agents act on them.
Evidence: opinion. No eval has been run yet.
Considered: Leaving this to a hosted scanner. Not every repository has one, and none reads instructions for agents.
What to do: Build the checks that match your CI. Never treat these rules as candidates for automatic removal.
