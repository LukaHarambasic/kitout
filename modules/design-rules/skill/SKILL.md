---
name: design-rules
description: Rules for building or changing user interfaces. Use when adding a screen, component, layout, colour, spacing, icon, animation or visual state, and when reviewing one.
---

# Design rules

These are concepts. The repository picks the values in its tokens, theme or component library. Look there
first and use what exists.

<!-- rule: one-primary-colour -->
### Use one primary colour, only for the main action

There is one primary colour. It marks the main action on a screen and nothing else: not headings, not
icons, not decoration. A second equally loud button means the screen hasn't decided what matters.

<!-- rule: colour-by-role -->
### Name colours by role, never by look

Components use roles such as background, muted text, danger or border. Raw colour values appear only where
the roles are defined. If a role is missing, add it there; don't put a value into the component.

<!-- rule: spacing-scale -->
### Take every distance from one scale

Related items sit closer together than unrelated ones, and the gap inside a group is smaller than the gap
around it. A one-off value usually means the grouping is wrong.

<!-- rule: all-states -->
### Build every state, not only the filled one

Anything that shows data has a loading, an empty and an error state. Anything interactive has hover, focus,
active and disabled. Build them in the same change, because nobody comes back for them.

<!-- rule: reuse-before-new -->
### Search for a component before you write one

Extend an existing component if the new use has the same purpose. Create one only for a new purpose, and
put it where the shared ones live. Two buttons that look almost alike are a defect.

<!-- rule: hierarchy-without-boxes -->
### Create hierarchy with size, weight and space first

Reach for borders, cards and shadows last. Never put a card inside a card. If everything is framed, nothing
stands out.

<!-- rule: colour-not-alone -->
### Never let colour carry the meaning alone

Pair it with text, an icon or a shape. Text meets WCAG AA contrast in both light and dark mode.

<!-- rule: keyboard-and-focus -->
### Keep everything usable with a keyboard

Use the native element that fits: a button for actions, a link for navigation. Focus stays visible, and
closing a dialog returns it to where it was.

<!-- rule: quiet-motion -->
### Animate only to explain a change

Motion shows where something came from or went. It's short, never blocks input and respects the reduced
motion setting. No decorative loops.

<!-- rule: no-generated-look -->
### Leave out the default AI look

No gradients on text, no emoji as icons, no glowing cards, no row of three identical feature boxes and no
badge above every heading, unless the design system already has them.
