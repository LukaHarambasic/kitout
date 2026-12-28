---
name: localization
description: Rules for text, numbers and dates that have to work in several languages. Use when adding user-facing strings, plurals, dates, times, currencies, sorting or layouts around text.
---

# Localization

Follow the library and key style the repository already uses. These rules cover what goes wrong around it.

<!-- rule: no-hardcoded-strings -->
### Put every visible string into the message files

This includes labels for screen readers, page titles, placeholders, error messages and notifications. Add
the key for every language the repository supports in the same change. If you can't translate it, follow the
repository's way of marking missing text; don't silently leave it out.

<!-- rule: whole-sentences -->
### Translate whole sentences

Never build a sentence from pieces or put a translated word into another string. Word order and endings
differ between languages. Use one message with named placeholders.

<!-- rule: real-plurals -->
### Use the library's plural forms

`count === 1` is wrong in many languages, and adding an "s" is wrong in nearly all of them. Use the plural
rules of the message format or `Intl.PluralRules`.

<!-- rule: format-with-locale -->
### Format dates, numbers and money with the locale

Use the platform's formatter with the active locale. Never join day, month and year by hand, and never
assume a dot or comma. The currency comes from the data, not from the language.

<!-- rule: local-calendar-day -->
### Keep calendar days and moments apart

A birthday or due date is a calendar day without a time zone. A log entry is a moment. Cutting the date off
a UTC timestamp gives the wrong day for half the world around midnight.

<!-- rule: room-for-text -->
### Leave room for longer text

Translations can be half as long again, and short labels can double. No fixed widths around text, no text
in images and no layout that depends on a word fitting in one line.

<!-- rule: context-for-translators -->
### Name keys by place and purpose

`invoice.delete.confirm` tells a translator more than `delete2` or the English text. Don't reuse one key for
two places only because the English words match.

<!-- rule: logical-directions -->
### Use start and end, not left and right

Logical properties make right-to-left languages work without a second layout. Mirror arrows that mean
forward or back; don't mirror logos or media controls.
