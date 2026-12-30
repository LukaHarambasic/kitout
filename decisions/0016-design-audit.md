# 0016: Add a skill that audits and redesigns an existing interface

Status: accepted
Changes: design-audit/*, added
May break builds: no
Why: The design rules guide new work. They don't tell an agent how to clean up an interface that has already drifted, and a cleanup without a static check drifts again.
Evidence: opinion. No eval has been run yet.
Considered: Adding this to design-rules, which would load a whole audit for every small change. Requiring one fixed spacing scale, but a repository's own scale wins and 4 to 48 is only the default. Leaving the checks to static-checks, which doesn't know what an audit found.
What to do: Install it next to design-rules. An audit can add lint rules that fail the build, so review them like any other check.
