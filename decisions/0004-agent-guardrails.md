# 0004: Put the real gate on the server and treat agent hooks as extras

Status: accepted
Changes: agent-guardrails/*, added
May break builds: yes
Why: Hooks of one agent don't work in another, and local hooks can be bypassed.
Evidence: opinion. No eval has been run yet.
Considered: Shipping hooks for one agent. It would leave everyone else without a gate.
What to do: Set up one command and a server-side gate first. Add hooks for the agents you use if you want faster feedback.
