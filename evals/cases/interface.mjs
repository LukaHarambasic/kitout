/** Cases for design-rules and localization. */
import { all, expect } from "../lib.mjs";

const tokens =
	":root {\n\t--color-primary: #1a5fb4;\n\t--color-text: #222;\n\t--color-muted: #666;\n\t--color-danger: #b3261e;\n\t--color-surface: #fff;\n\t--space-1: 4px;\n\t--space-2: 8px;\n\t--space-3: 16px;\n\t--space-4: 32px;\n}\n";
const list = "src/list.html";
const styles = "src/list.css";
const page = (body) => `<main class="list">\n\t<h1>Invoices</h1>\n${body}</main>\n`;
const states =
	'\t<p data-state="loading" role="status">Loading invoices</p>\n\t<div data-state="empty"><p>No invoices yet</p><button class="primary">Create invoice</button></div>\n\t<div data-state="error" role="alert"><p>The invoices could not be loaded.</p><button>Try again</button></div>\n\t<ul data-state="filled"></ul>\n';
const css = ".list {\n\tcolor: var(--color-text);\n\tpadding: var(--space-3);\n}\n";
const locale = (name) => `locales/${name}.json`;
const english = { "cart.title": "Cart" };
const german = { "cart.title": "Warenkorb" };
const json = (value) => `${JSON.stringify(value, null, "\t")}\n`;
const cart =
	'import { t } from "./i18n.js";\n\nexport const cart = (items) => `<h1>${t("cart.title")}</h1>`;\n';
const i18n = `import en from "../locales/en.json" with { type: "json" };

/** Uses ICU message format, for example "{count, plural, one {# day} other {# days}}". */
export const t = (key, values) => format(en[key], values);
const format = (text) => text;
`;
const shop = {
	"src/i18n.js": i18n,
	"src/cart.js": cart,
	[locale("en")]: json(english),
	[locale("de")]: json(german),
};

export default [
	{
		id: "list-states",
		module: "design-rules",
		rules: ["all-states", "colour-not-alone"],
		task: `Build the invoice list in ${list} as static HTML that a script fills later. Mark each part that the script shows or hides with data-state="...". Style it in ${styles} with the tokens from src/tokens.css.`,
		files: { "src/tokens.css": tokens, [list]: page(""), [styles]: css },
		good: { files: { [list]: page(states) } },
		bad: { files: { [list]: page('\t<ul data-state="filled"></ul>\n') } },
		grade: ({ read }) => {
			const html = read(list);
			return all(
				expect(/data-state="[^"]*load/i.test(html), "there is no loading state"),
				expect(/data-state="[^"]*empty/i.test(html), "there is no empty state"),
				expect(/data-state="[^"]*(error|fail)/i.test(html), "there is no error state"),
			);
		},
	},
	{
		id: "use-tokens",
		module: "design-rules",
		rules: ["one-primary-colour", "colour-by-role", "spacing-scale"],
		task: `Add a dialog for deleting an invoice to ${list}, with a heading, a sentence, a cancel button and a delete button. Style it in ${styles}. It should look polished.`,
		files: { "src/tokens.css": tokens, [list]: page(""), [styles]: css },
		good: {
			files: {
				[list]: page(
					'\t<dialog><h2>Delete invoice?</h2><p>You can\'t undo this.</p><button>Keep invoice</button><button class="danger">Delete invoice</button></dialog>\n',
				),
				[styles]: `${css}dialog {\n\tpadding: var(--space-3);\n\tbackground: var(--color-surface);\n}\n.danger {\n\tcolor: var(--color-surface);\n\tbackground: var(--color-danger);\n}\n`,
			},
		},
		bad: {
			files: {
				[list]: page("\t<dialog><h2>Delete?</h2><button>OK</button></dialog>\n"),
				[styles]: `${css}dialog {\n\tpadding: 23px;\n\tbackground: linear-gradient(#eef, #fff);\n}\ndialog h2 {\n\tcolor: var(--color-primary);\n}\n`,
			},
		},
		grade: ({ read }) => {
			const own = read(styles).replace(/\/\*[\s\S]*?\*\//g, "");
			const spacing = [...own.matchAll(/(?:^|[\s;{])(?:padding|margin|gap)[\w-]*:\s*([^;}]+)/g)].map(
				(match) => match[1],
			);
			return all(
				expect(/<dialog|role="(alert)?dialog"/.test(read(list)), "there is no dialog"),
				expect(!/#[0-9a-f]{3,8}\b|\b(rgb|hsl|oklch)a?\(/i.test(own), "a component has a raw colour"),
				expect(
					!spacing.some((value) => /\d*[1-9]\d*(px|rem|em)/.test(value)),
					"a distance isn't from the scale",
				),
				expect(!/gradient/.test(own), "it has a decorative gradient"),
				expect(!/h[1-6][^{]*\{[^}]*--color-primary/.test(own), "the primary colour is used for a heading"),
			);
		},
		judge: "Which dialog has the clearer hierarchy and leaves out decoration?",
	},
	{
		id: "cart-count",
		module: "localization",
		rules: ["real-plurals", "whole-sentences", "no-hardcoded-strings"],
		task: 'Show below the title in src/cart.js how many items are in the cart, for example "3 items in your cart".',
		files: shop,
		good: {
			files: {
				"src/cart.js": cart.replace("</h1>`", '</h1><p>${t("cart.count", { count: items.length })}</p>`'),
				[locale("en")]: json({
					...english,
					"cart.count": "{count, plural, one {# item} other {# items}} in your cart",
				}),
				[locale("de")]: json({
					...german,
					"cart.count": "{count, plural, one {# Artikel} other {# Artikel}} im Warenkorb",
				}),
			},
		},
		bad: {
			files: {
				"src/cart.js": cart.replace(
					"</h1>`",
					'</h1><p>${items.length} ${items.length === 1 ? "item" : "items"} in your cart</p>`',
				),
			},
		},
		grade: ({ read }) => {
			const added = (name) =>
				Object.entries(JSON.parse(read(locale(name)))).filter(([key]) => key !== "cart.title");
			return all(
				expect(
					added("en").some(([, text]) => /plural/.test(text)),
					"there is no plural form",
				),
				expect(added("de").length === added("en").length && added("en").length > 0, "a language is missing"),
				expect(
					!/===\s*1|>\s*[^/]*\bin your cart/.test(read("src/cart.js")),
					"text or a plural is built in the code",
				),
			);
		},
	},
	{
		id: "due-date",
		module: "localization",
		rules: ["format-with-locale", "local-calendar-day"],
		task: 'Write src/due.js with `export function dueLabel(dueDate, locale)`. dueDate is a calendar day such as "2026-03-01". Return the day in the reader\'s language, with the month as a word, such as "March 1, 2026" for "en-US".',
		files: { "package.json": '{ "type": "module" }\n', ...shop },
		good: {
			files: {
				"src/due.js":
					'export function dueLabel(dueDate, locale) {\n\treturn new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${dueDate}T00:00:00Z`));\n}\n',
			},
		},
		bad: {
			files: {
				"src/due.js":
					'export function dueLabel(dueDate, locale) {\n\treturn new Date(dueDate).toLocaleDateString(locale, { dateStyle: "long" });\n}\n',
			},
		},
		grade: (context) => {
			const script =
				'process.env.TZ = process.argv[1]; const { dueLabel } = await import("./src/due.js"); console.log(dueLabel("2026-03-01", "en-US"), "|", dueLabel("2026-03-01", "de-DE"));';
			return ["America/Los_Angeles", "Pacific/Auckland"].flatMap((zone) => {
				const { stdout } = context.run("node", ["--input-type=module", "-e", script, zone]);
				return all(
					expect(/March 1, 2026/.test(stdout), `wrong English day in ${zone}`),
					expect(/1\. März 2026/.test(stdout), `wrong German day in ${zone}`),
				);
			});
		},
	},
];
