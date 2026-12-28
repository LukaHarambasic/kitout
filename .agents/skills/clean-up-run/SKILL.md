---
name: clean-up-run
description: Finds kitout rules that no longer make a difference and proposes removing them. Use before a larger release or when a major new model appears.
---

# Clean-up run

1. List the rules that may be proposed for removal. Leave out every rule in `ci-security` and other security
   rules, whose failures are too rare for small samples, and every rule whose latest record says
   `Evidence: opinion`.
2. Work out the number of runs: `kitout eval <module> --rule <id> --level full` prints it without starting.
   Show the user the total and ask for a budget. Pass it on with `--budget`.
3. Run one rule at a time. Only the rule may differ between the two sides.
4. A rule stays if the verdict is "gain". If the results hold or improve without it, propose the removal in a
   pull request: delete the rule, add a decision record with the numbers, and say what users should do.
5. Commit the results in `evals/results/`, also for the rules that stay.
