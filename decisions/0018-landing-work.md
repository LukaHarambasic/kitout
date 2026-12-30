# 0018: Describe how finished work lands in each repository

Status: accepted
Changes: landing-work/*, added
May break builds: no
Why: Agents stop with finished work on their own computer, or call it landed without checking, when nobody wrote down who pushes and merges.
Evidence: repeated correction. In 30 days of one person's agent sessions across several repositories, 76 of about 600 messages, in 46 of 100 sessions, asked for a commit, push or merge. In 17 they asked whether work was pushed, in 18 they asked for the latest main and in 19 for a cleanup. Nearly 60 of the 76 came after one repository had a rule to commit straight to main that didn't say who pushes. The counts come from text matching and are approximate. A quick eval, with one run per side, didn't support the rule: agents passed all three cases without it and two of three with it. In the failed case a person asked for finished work to go straight to main, and the agent with the rule kept the old approval step and asked about it. The cases also don't test the repeated question itself. A person decided to add the rule anyway.
Considered: One fixed route for everyone. Some repositories push to main and others use pull requests and a merge queue, so a fixed route would contradict their server rules.
What to do: Write down the route you already use and have a person confirm who may push and merge. Then build the other three checks around it.
