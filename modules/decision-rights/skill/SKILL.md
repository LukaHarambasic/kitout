---
name: decision-rights
description: Which decisions an agent makes alone, which it reports and which it asks about first. Use before choosing an approach, adding a dependency, changing behaviour, deleting something or asking the user a question.
---

# Decision rights

If a decision fits two levels, the stricter one applies. This list is a starting point; the repository or the
person can move the lines.

<!-- rule: decide-alone -->
### Decide alone when it is easy to undo, invisible to users and inside the task

Names inside the code, file structure, helper functions, test layout, and patterns the code base already
uses. Don't ask about these and don't list them in your report.

<!-- rule: decide-and-tell -->
### Decide and say so when others will notice or maintain it

A small development tool, a refactoring beyond the task, a skipped check with its reason, an assumption that
shaped the result. One line each in the report is enough.

<!-- rule: ask-first -->
### Ask first when it is hard to undo, visible to users, costs money or adds risk

- Product behaviour and visual direction
- Data migrations and deletion
- Logins and permissions
- New services and production dependencies
- Public interfaces and publishing
- Making a check easier to pass

Finish everything that doesn't depend on the answer before you stop.

<!-- rule: ask-well -->
### Bring a recommendation, not an open question

Give the options, the one you recommend and what each would cost to reverse, in words that need no
knowledge of the code. Collect questions and ask them together.

<!-- rule: look-before-asking -->
### Look it up before you ask

If the code, the documentation or the history answers the question, use that answer and name the source. Ask
only what a person alone can know.

<!-- rule: task-is-the-limit -->
### Don't widen the task on your own

If you find another problem, finish the task and mention the problem. An unrelated fix in the same change is
harder to review and to undo.
