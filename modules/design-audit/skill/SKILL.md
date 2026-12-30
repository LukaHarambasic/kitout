---
name: design-audit
description: Audits an existing interface and redesigns it with fewer, stronger elements, then adds static checks against design-system drift. Use when asked to audit, clean up, polish, simplify or redesign a screen, component or whole product, not for a small change to one element.
---

# Design audit

Look at the running interface if you can, in every theme and at a narrow and a wide size. Otherwise say that you
only read the code. If the repository has the `design-rules` skill, it applies to everything you build here.

<!-- rule: inventory-first -->
### List what is there before you change it

Go through every component, colour, state, text style, border, radius, gap and icon in scope. Note where the
same thing looks different and where different things look the same. Check alignment edge by edge. Each finding
names the place and what is wrong there.

<!-- rule: strict-spacing -->
### Leave no distance outside the scale

Use the repository's spacing scale. If it has none, define 4, 8, 12, 16, 24, 32 and 48 as tokens. Move every
margin, padding and gap in scope onto it. Choose the step by how closely the items belong together.

<!-- rule: strengthen-tokens -->
### Fix the system, not only the screen

When the same correction comes up twice, make it a token or a component variant. Cover radius, elevation and
the interaction states as well as colour. Give exact names and values, merge near-duplicates, and remove
tokens that nothing uses any more.

<!-- rule: small-type-scale -->
### Cut the type scale down

Define a few text styles, each with a size, weight and line height, and give each a job. Two styles that are
hard to tell apart become one. Every piece of text in scope uses one of them.

<!-- rule: one-icon-style -->
### Use one icon style

One set, one stroke width and a few fixed sizes, aligned with the text beside them. Remove an icon that only
repeats its label. An icon that stands alone needs an accessible name.

<!-- rule: no-puzzles -->
### Remove what makes people stop and think

- Controls look like what they do, and things that do nothing don't look clickable.
- Every action shows at once that it worked, is running or failed.
- Impossible choices can't be made, instead of failing afterwards.
- A control sits next to what it changes.
- Names are the obvious ones, and the next step is in sight.

<!-- rule: delete-first -->
### Delete before you restyle

For each element, ask what a person would lose without it. If the answer is nothing, remove it: labels that
repeat the content, borders around what space already groups, decoration, a second way to do the same thing.

<!-- rule: keep-the-function -->
### Never delete a function to get a cleaner screen

Actions, data, warnings, form labels, focus outlines and accessible names stay reachable. If a feature itself
seems unnecessary, propose its removal and let the person decide.

<!-- rule: drift-becomes-a-check -->
### Turn drift into a static check

For every finding, ask whether a check could have stopped it. If the interface drifted from the system (a raw
colour, a distance off the scale, a one-off text style, a second icon set, a copy of a shared component), add a
check in the same change:

- Extend the linter the repository already runs, in the command that CI runs. A violation fails; it doesn't warn.
- The message names the token or component to use instead.
- Put the old mistake back and see the check fail, then remove it.
- Drift outside the scope goes into a baseline that can only shrink.

Don't write a check that guesses. Alignment, hierarchy and wording need eyes, so list those as not checkable,
each with the reason.

<!-- rule: show-the-reasons -->
### Hand over the reasons and the specification

For each major change, say what it was, what it is now and which problem that solves. Then list the final
spacing, type and icon values, and the checks you added. Name what you left alone and what you couldn't check.
