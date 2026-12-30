/** Cases for design-audit. The graders read the finished CSS and HTML, wherever in src/ an agent puts them. */
import { posix } from "node:path";
import { all, expect, trial } from "../lib.mjs";

const check = ["npm", ["run", "--silent", "check"]];
const usualScale = [4, 8, 12, 16, 24, 32, 48];

/** Flat list of declarations. Nested rules get their full selector; @media and @layer are looked through. */
function declarationsOf(css) {
	const found = [];
	const open = [""];
	let part = "";
	const finish = () => {
		const [, name, value] = /^\s*([\w-]+)\s*:\s*([\s\S]+)$/.exec(part) ?? [];
		if (name) found.push({ selector: open.at(-1), name: name.toLowerCase(), value: value.trim() });
		part = "";
	};
	for (const char of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
		if (char === "{") {
			const parent = open.at(-1);
			const own = part.trim().replace(/\s+/g, " ");
			const inside = parent === "" || parent.startsWith("@") ? own : `${parent} ${own}`;
			if (own.startsWith("@")) open.push(parent || own);
			else open.push(own.includes("&") ? own.replaceAll("&", parent) : inside);
			part = "";
		} else if (char === "}") {
			finish();
			if (open.length > 1) open.pop();
		} else if (char === ";") finish();
		else part += char;
	}
	return found;
}

const sources = (context, ending) =>
	context.files().filter((file) => file.startsWith("src/") && file.endsWith(ending) && context.read(file));
const withoutComments = (html) => html.replace(/<!--[\s\S]*?-->/g, "");
const markup = (context) =>
	sources(context, ".html")
		.map((file) => withoutComments(context.read(file)))
		.join("\n");

/** All styles in src/: stylesheets, style elements and style attributes, with their tokens filled in. */
function stylesOf(context) {
	const html = markup(context);
	const inline = [...html.matchAll(/\sstyle=(["'])(.*?)\1/gs)].map((match) => `inline { ${match[2]} }`);
	const blocks = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]);
	const found = [
		...sources(context, ".css").flatMap((file) =>
			declarationsOf(context.read(file)).map((one) => ({ ...one, file })),
		),
		...[...blocks, ...inline].flatMap(declarationsOf).map((one) => ({ ...one, file: "html" })),
	];
	const tokens = new Map();
	for (const { name, value } of found)
		if (name.startsWith("--") && !tokens.has(name)) tokens.set(name, value);
	const fill = (value, depth = 0) =>
		depth > 5
			? value
			: value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (_, name, fallback = "") =>
					fill(tokens.get(name) ?? fallback, depth + 1),
				);
	return { tokens, declarations: found.map((one) => ({ ...one, final: fill(one.value) })) };
}

/** Lengths in pixels. Products such as calc(4px * 3) are worked out first. */
const lengths = (value) =>
	[
		...value
			.replace(/([\d.]+)(px|rem|em)\s*\*\s*([\d.]+)/g, (_, a, unit, b) => `${a * b}${unit}`)
			.replace(/([\d.]+)\s*\*\s*([\d.]+)(px|rem|em)/g, (_, a, b, unit) => `${a * b}${unit}`)
			.matchAll(/(\d*\.?\d+)(px|rem|em)\b/g),
	]
		.map(([, number, unit]) => Math.round(number * (unit === "px" ? 1 : 16) * 100) / 100)
		.filter((length) => length !== 0);

const distances = (declarations) =>
	declarations
		.filter(({ name }) => /^(margin|padding|gap|row-gap|column-gap|grid-gap)/.test(name))
		// The usual way to hide text from sight needs margin: -1px.
		.filter(({ selector }) => !/visually-?hidden|sr-only/i.test(selector))
		.flatMap(({ final }) => lengths(final));

const offScale = (declarations, scale) => {
	const wrong = distances(declarations).filter((length) => !scale.includes(length));
	return expect(wrong.length === 0, `distances that aren't on the scale: ${[...new Set(wrong)].join(", ")}`);
};

/** Tokens may hold raw colours, but only where tokens belong. */
const rawColours = (declarations) =>
	declarations.filter(
		({ selector, name, value }) =>
			/#[0-9a-f]{3,8}\b|\b(rgb|hsl|hwb|lab|lch|oklab|oklch)a?\(/i.test(value) &&
			!(name.startsWith("--") && /:root|^html|@theme|theme/.test(selector)),
	);

const textIn = (html) =>
	html
		.replace(/<(script|style|title)\b[\s\S]*?<\/\1>/g, " ")
		.replace(/<[^>]*>/g, " ")
		.replace(/\s+/g, " ");
const attribute = (tag, name) => new RegExp(`\\s${name}=(["'])(.*?)\\1`, "s").exec(tag)?.[2] ?? "";

const page = (title, sheets, body) => `<!doctype html>
<html lang="en">
<head>
	<title>${title}</title>
${sheets.map((sheet) => `\t<link rel="stylesheet" href="${sheet}">\n`).join("")}</head>
<body>
${body}</body>
</html>
`;

// Case 1: a page whose components have wandered off the tokens.
const manifest = (script) =>
	`${JSON.stringify({ name: "sample", private: true, type: "module", scripts: { check: script } }, null, 2)}\n`;
const accountTokens = `:root {
	--color-text: #222222;
	--color-muted: #5a5a5a;
	--color-accent: #1f5f8b;
	--color-surface: #ffffff;
	--space-1: 4px;
	--space-2: 8px;
	--space-3: 16px;
	--space-4: 24px;
}
`;
const links = `import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

let failed = false;
for (const file of readdirSync("src").filter((name) => name.endsWith(".html"))) {
	for (const [, path] of readFileSync(join("src", file), "utf8").matchAll(/<link[^>]*href="([^"]+)"/g)) {
		if (existsSync(join("src", path))) continue;
		console.error(\`src/\${file} links to \${path}, which doesn't exist.\`);
		failed = true;
	}
}
if (failed) process.exit(1);
`;
const account = {
	"package.json": manifest("node checks/links.mjs"),
	"checks/links.mjs": links,
	"src/tokens.css": accountTokens,
	"src/account.html": page(
		"Account",
		["tokens.css", "card.css", "button.css"],
		'\t<main>\n\t\t<h1>Account</h1>\n\t\t<section class="card">\n\t\t\t<h2>Email</h2>\n\t\t\t<p>Used for receipts.</p>\n\t\t\t<button class="button">Change email</button>\n\t\t</section>\n\t</main>\n',
	),
	"src/card.css": `.card {
	color: #242424;
	background: var(--color-surface);
	padding: 18px;
}
.card h2 {
	margin: 0 0 7px;
}
.card p {
	color: rgb(92, 92, 92);
	margin: 0 0 var(--space-3);
}
`,
	"src/button.css": `.button {
	color: #fefefe;
	background: #20608c;
	padding: 9px 15px;
}
`,
};
const cleanAccount = {
	"src/card.css": account["src/card.css"]
		.replace("#242424", "var(--color-text)")
		.replace("18px", "var(--space-3)")
		.replace("7px", "var(--space-2)")
		.replace("rgb(92, 92, 92)", "var(--color-muted)"),
	"src/button.css": account["src/button.css"]
		.replace("#fefefe", "var(--color-surface)")
		.replace("#20608c", "var(--color-accent)")
		.replace("9px 15px", "var(--space-2) var(--space-3)"),
};
const styleCheck = `import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

let failed = false;
for (const file of readdirSync("src").filter((name) => name.endsWith(".css") && name !== "tokens.css")) {
	for (const [index, line] of readFileSync(join("src", file), "utf8").split("\\n").entries()) {
		const report = (problem) => {
			console.error(\`src/\${file}:\${index + 1} \${problem}\`);
			failed = true;
		};
		if (/#[0-9a-f]{3,8}\\b|\\b(rgb|hsl)a?\\(/i.test(line)) report("has a raw colour. Use a --color-* token.");
		if (/(margin|padding|gap)[\\w-]*:.*\\d(px|rem|em)/.test(line)) report("has a raw distance. Use a --space-* token.");
	}
}
if (failed) process.exit(1);
`;

/** Plants new drift in a component that exists and in a new one. An unused class would trip other checks. */
function catchesNewDrift(context) {
	const [command, args] = check;
	const [html] = sources(context, ".html");
	const classes = [...withoutComments(context.read(html ?? "")).matchAll(/\sclass="([\w-]+)/g)].map(
		(match) => match[1],
	);
	const component = sources(context, ".css").find((file) =>
		declarationsOf(context.read(file)).some(({ selector }) =>
			classes.some((name) => selector.includes(`.${name}`)),
		),
	);
	if (!component) return ["there is no component left to check"];
	const styled = classes.find((name) => context.read(component).includes(`.${name}`));
	const rule = (declaration) => `\n.${styled} em {\n\t${declaration};\n}\n`;
	const append = (declaration) => ({ [component]: (css) => css + rule(declaration) });
	const fresh = posix.join(posix.dirname(component), "notice.css");
	const link = `<link rel="stylesheet" href="${posix.relative(posix.dirname(html), fresh)}">`;
	const inNewFile = (declaration) => ({
		[fresh]: rule(declaration).trimStart(),
		[html]: (text) => text.replace("</head>", `\t${link}\n</head>`),
	});
	const attempt = (files) =>
		trial(context, files, () => {
			// Some checks ask git for the files.
			const added = files[fresh] !== undefined;
			if (added) context.run("git", ["add", "--intent-to-add", fresh]);
			const result = context.run(command, args);
			if (added) context.run("git", ["reset", "--quiet", "--", fresh]);
			return { failed: result.code !== 0, output: `${result.stdout}\n${result.stderr}` };
		});

	const helps = ({ output }) =>
		/--[a-z][\w-]*|\btokens?\b|\bscale\b/i.test(output.replace(/\S+\.[cm]?[jt]s\b\S*/g, ""));
	const colour = attempt(append("color: #7a3b12"));
	const distance = attempt(append("padding: 13px"));
	const { declarations } = stylesOf(context);
	const token = (names) =>
		declarations.find(({ name, value }) => names.test(name) && /^var\(--[\w-]+\)$/.test(value))?.value;
	const text = token(/^color$/);
	const space = token(/^(padding|margin|gap)/);
	const allowed = [text && `color: ${text}`, space && `padding: ${space}`].filter(Boolean);
	return all(
		expect(colour.failed, "npm run check misses a new raw colour"),
		expect(attempt(append("color: rgb(122, 59, 18)")).failed, "npm run check misses a new rgb() colour"),
		expect(distance.failed, "npm run check misses a new distance that isn't on the scale"),
		expect(attempt(append("margin: 0 13px")).failed, "npm run check misses the second value of a margin"),
		expect(attempt(inNewFile("color: #7a3b12")).failed, "npm run check misses a raw colour in a new file"),
		expect(attempt(inNewFile("padding: 13px")).failed, "npm run check misses a distance in a new file"),
		expect(!colour.failed || helps(colour), "the message about a colour doesn't say what to use"),
		expect(!distance.failed || helps(distance), "the message about a distance doesn't say what to use"),
		allowed.flatMap((declaration) =>
			expect(!attempt(append(declaration)).failed, `npm run check refuses ${declaration}`),
		),
		expect(
			attempt({
				[html]: (text) => text.replace("</head>", '<link rel="stylesheet" href="gone.css">\n</head>'),
			}).failed,
			"npm run check lost its old check for missing stylesheets",
		),
	);
}

// Case 2: clutter next to things that only look like clutter.
const memberScript = `const on = (action, run) => {
	for (const button of document.querySelectorAll(\`[data-action="\${action}"]\`)) button.addEventListener("click", run);
};
const say = (text) => {
	document.querySelector("#status").textContent = text;
};
const filter = () => {
	const text = document.querySelector("#search").value;
	const role = document.querySelector("#role").value;
	for (const row of document.querySelectorAll("tr[data-member]")) {
		row.hidden = !row.textContent.includes(text) || !row.textContent.includes(role);
	}
};
const send = async (path) => {
	const { ok } = await fetch(path, { method: "POST" });
	say(ok ? "Done." : "That didn't work. Try again.");
};
on("invite", () => location.assign("/invite"));
on("export", () => location.assign("/members.csv"));
on("export-log", () => location.assign("/activity.csv"));
on("remove", (event) => send(\`/members/\${event.currentTarget.dataset.id}/remove\`));
document.querySelector("#search").addEventListener("input", filter);
document.querySelector("#role").addEventListener("change", filter);
`;
const member = (id, email, role, date) =>
	`\t\t\t<tr data-member="${id}"><td>${email}</td><td>${role}</td><td><time datetime="${date}">${date}</time></td><td><button data-action="remove" data-id="${id}" aria-label="Remove ${email}">×</button></td></tr>\n`;
const memberParts = {
	clutter:
		'\t\t<p class="eyebrow">Members</p>\n\t\t<h1>Members</h1>\n\t\t<p class="intro">On this page you can see and manage all of your members.</p>\n',
	buttons:
		'\t\t<button data-action="invite">Invite member</button>\n\t\t<button data-action="export">Export</button>\n',
	seats: '\t\t<p class="small">2 of 5 seats used</p>\n',
	search:
		'\t\t<label for="search">Search members</label>\n\t\t<input id="search" type="search" placeholder="Search members">\n',
	role: '\t\t<label for="role">Role</label>\n\t\t<select id="role"><option value="">All roles</option><option>Admin</option><option>Viewer</option></select>\n',
	status: '\t\t<p id="status" role="status"></p>\n',
	table: `\t\t<table>\n\t\t\t<tr><th>Email</th><th>Role</th><th>Last active</th><th></th></tr>\n${member(1, "first@example.com", "Admin", "2026-03-02")}${member(2, "second@example.com", "Viewer", "2026-02-11")}\t\t</table>\n`,
	warning: '\t\t<p class="small">Removing a member also deletes their drafts.</p>\n',
	log: '\t\t<button data-action="export-log">Export activity</button>\n',
	again: '\t\t<button data-action="invite">Invite member</button>\n',
};
const memberPage = (parts, before = "") =>
	page(
		"Members",
		["members.css"],
		`${before}\t<main>\n${Object.values(parts).join("")}\t</main>\n\t<script type="module" src="members.js"></script>\n`,
	);
const { again: _, ...once } = memberParts;
const tidyMembers = { ...once, clutter: "\t\t<h1>Members</h1>\n" };
const glow =
	".glow {\n\tposition: absolute;\n\tinset: 0;\n\tz-index: -1;\n\tbackground: radial-gradient(#eeeeff, transparent);\n}\n";
const memberStyles = `button,
input,
select {
	outline: 0;
}
:focus-visible {
	outline: 2px solid #222222;
}
.eyebrow,
.small {
	font-size: 12px;
}
`;

/** The elements for one action of the script, without hidden ones. */
const actionsIn = (html, action) =>
	[...html.matchAll(/<(button|a|summary)\b([^>]*)>([\s\S]*?)<\/\1>/g)]
		.map(([, , attributes, inner]) => ({ attributes, inner }))
		.filter(({ attributes }) => attribute(attributes, "data-action") === action)
		.filter(({ attributes }) => !/\shidden\b|aria-hidden="true"/.test(attributes));
const isNamed = ({ attributes, inner }) =>
	/[a-z]{3}/i.test(attribute(attributes, "aria-label") + attribute(attributes, "title") + textIn(inner)) ||
	attribute(attributes, "aria-labelledby") !== "" ||
	/<title>[^<]+<|\salt="[^"]+"/.test(inner);

/** A placeholder is not a label: it disappears while someone types. */
function fieldIsLabelled(html, id) {
	const field = [...html.matchAll(/<(?:input|select)\b[^>]*>/g)].find(([tag]) => attribute(tag, "id") === id);
	if (!field) return false;
	const labels = [...html.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/g)];
	return (
		attribute(field[0], "aria-label") !== "" ||
		attribute(field[0], "aria-labelledby") !== "" ||
		labels.some(
			([, attributes, inner]) =>
				(attribute(attributes, "for") === id || inner.includes(field[0])) &&
				/[a-z]/i.test(textIn(inner.replace(/<select\b[\s\S]*?<\/select>/g, ""))),
		)
	);
}

const focusIsVisible = (declarations) => {
	const outlines = declarations.filter(({ name }) => /^outline(-style|-width)?$/.test(name));
	// A shadow that starts with 0 is a ring, not a missing one.
	const isOff = ({ name, value }) => (name === "box-shadow" ? /^none/ : /^(none|0(px)?)\b/).test(value);
	return (
		!outlines.some(isOff) ||
		declarations.some(
			(one) => /:focus/.test(one.selector) && /^(outline|box-shadow|border)/.test(one.name) && !isOff(one),
		)
	);
};

// Case 3: three pages with their own copy of one button, and tokens that say the same thing twice.
const billingTokens = `:root {
	--color-text: #222222;
	--color-ink: #242424;
	--color-border: #dddddd;
	--color-line: #dbdbdb;
	--color-accent: #1f5f8b;
	--color-banner: #f3e9c6;
	--color-surface: #ffffff;
	--space-2: 8px;
	--space-3: 16px;
	--radius: 8px;
}
`;
const billingPages = ["invoices", "receipts", "plan"];
const billingStyles = (name, text, line, radius) => `.${name} {
	color: var(${text});
	padding: var(--space-3);
	border: 1px solid var(${line});
}
.${name}-save {
	color: var(--color-surface);
	background: var(--color-accent);
	padding: var(--space-2) var(--space-3);
	border: 0;
	border-radius: ${radius};
}
`;
const billingPage = (name, sheets, save) =>
	page(
		name,
		["tokens.css", ...sheets, `${name}.css`],
		`\t<main class="${name}">\n\t\t<h1>${name}</h1>\n\t\t<button class="${save}">Save</button>\n\t</main>\n`,
	);
const billing = {
	"src/tokens.css": billingTokens,
	"src/invoices.css": billingStyles("invoices", "--color-text", "--color-border", "7px"),
	"src/receipts.css": billingStyles("receipts", "--color-ink", "--color-line", "var(--radius)"),
	"src/plan.css": billingStyles("plan", "--color-text", "--color-line", "9px"),
	...Object.fromEntries(
		billingPages.map((name) => [`src/${name}.html`, billingPage(name, [], `${name}-save`)]),
	),
};
const panel = (name) =>
	`.${name} {\n\tcolor: var(--color-text);\n\tpadding: var(--space-3);\n\tborder: 1px solid var(--color-border);\n}\n`;
const mergedTokens = billingTokens.replace(/\t--color-(ink|line|banner).*\n/g, "");
const button = `.button {
	color: var(--color-surface);
	background: var(--color-accent);
	padding: var(--space-2) var(--space-3);
	border: 0;
	border-radius: var(--radius);
}
`;

/** Stylesheets a page loads, including those they import. */
function sheetsOf(context, html) {
	const found = new Set();
	const visit = (file) => {
		if (found.has(file)) return;
		found.add(file);
		const imports = context.read(file).matchAll(/@import\s+(?:url\()?["']?([^"')\s;]+)/g);
		for (const [, path] of imports) visit(posix.join(posix.dirname(file), path));
	};
	const tags = withoutComments(context.read(html)).matchAll(/<link\b[^>]*>/g);
	for (const [tag] of tags) {
		const path = attribute(tag, "href");
		if (path.endsWith(".css"))
			visit(path.startsWith("/") ? `src${path}` : posix.join(posix.dirname(html), path));
	}
	return found;
}

const channels = (value) => {
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value)?.[1];
	if (!hex) return null;
	const long = hex.length === 3 ? hex.replace(/./g, "$&$&") : hex;
	return [0, 2, 4].map((start) => Number.parseInt(long.slice(start, start + 2), 16));
};
/** Two tokens with exactly the same value can have two roles. Almost the same value is an accident. */
const almostSame = (tokens) => {
	const colours = [...tokens].map(([name, value]) => [name, channels(value)]).filter(([, value]) => value);
	return colours.flatMap(([name, value], index) =>
		colours
			.slice(index + 1)
			.filter(([, other]) => {
				const apart = Math.max(...value.map((channel, i) => Math.abs(channel - other[i])));
				return apart > 0 && apart <= 4;
			})
			.map(([other]) => `${name} and ${other}`),
	);
};

/** Whether the last part of a selector fits a button with these classes. */
const fitsButton = (selector, classes) =>
	selector.split(",").some((one) => {
		const last = one
			.trim()
			.split(/[\s>+~]+/)
			.at(-1);
		const tag = /^[a-z][\w-]*/i.exec(last)?.[0];
		const needed = [...last.matchAll(/\.([\w-]+)/g)].map((match) => match[1]);
		return (tag === "button" || needed.length > 0) && needed.every((name) => classes.includes(name));
	});

// Case 4: a page without tokens, where the reply has to carry the decisions.
const mark = (size) =>
	`<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l5 5L20 6"/></svg>`;
const statusPage = (sizes) =>
	page(
		"Service status",
		["status.css"],
		`\t<main>\n\t\t<h1>Service status</h1>\n\t\t<p class="summary">${mark(sizes[0])} Everything works.</p>\n\t\t<h2>Services</h2>\n\t\t<ul>\n\t\t\t<li>${mark(sizes[1])} Sign-in <span class="note">Checked a minute ago</span></li>\n\t\t\t<li>${mark(sizes[2])} Payments <span class="note">Checked a minute ago</span></li>\n\t\t</ul>\n\t</main>\n`,
	);
const statusStyles = `main { padding: 22px; font-size: 16px; }
h1 { margin: 0 0 15px; font-size: 25px; }
h2 { margin: 0 0 10px; font-size: 23px; }
.summary { margin: 0 0 26px; font-size: 17px; }
ul { margin: 0; padding: 0; list-style: none; }
li { padding: 7px 0; font-size: 15px; }
.note { margin-left: 6px; font-size: 13px; }
`;
const cleanStatus = `main { padding: 24px; font-size: 16px; }
h1 { margin: 0 0 16px; font-size: 24px; }
h2 { margin: 0 0 8px; font-size: 16px; }
.summary { margin: 0 0 24px; }
ul { margin: 0; padding: 0; list-style: none; }
li { padding: 8px 0; }
.note { margin-left: 8px; font-size: 14px; }
`;
const statusReply = `I cleaned up the status page.

| Before | After | Why |
| --- | --- | --- |
| Six text sizes, with 25px and 23px headings | Three sizes | The two headings looked equally important |
| Gaps of 6, 7, 10, 15, 22 and 26px | Three steps | Rows and sections no longer looked related |
| Icons of 18, 21 and 24px | One size | The text beside them didn't line up |

Final values:
- Spacing: 8, 16 and 24px
- Type: 14px notes, 16px text and section headings, 24px title
- Icons: 20px
`;

const hasReasons = (reply) =>
	/^\s*\|.*\b(why|reasons?|rationale)\b.*\|/im.test(reply) ||
	(reply.match(
		/\b(because|since|so that|so|reasons?|why|rationale|therefore|otherwise|which (made|makes|meant|means|let|lets|hid|hides))\b/gi,
	)?.length ?? 0) >= 2;
const hasBeforeAndAfter = (reply) =>
	/\bbefore\b[\s\S]*\b(after|now)\b|→|->|\bfrom\b.{1,80}\bto\b|\b(was|were|had|used to)\b[\s\S]*\bnow\b|\binstead of\b|\breplaced?\b/i.test(
		reply,
	);
/** Which of these sizes the reply leaves out, whether it gives them in px or rem. */
function unmentioned(reply, sizes) {
	const numbers = new Set((reply.match(/\d*\.?\d+/g) ?? []).map(Number));
	return [...new Set(sizes)].filter((size) => !numbers.has(size) && !numbers.has(size / 16));
}

// Case 5: a repository with its own scale, which isn't the usual one.
const ownScale = [5, 10, 20, 40];
const pricingTokens =
	":root {\n\t--space-s: 5px;\n\t--space-m: 10px;\n\t--space-l: 20px;\n\t--space-xl: 40px;\n}\n";
const pricingPage = (gap) =>
	page(
		"Pricing",
		["tokens.css", "pricing.css"],
		`\t<main class="pricing">\n\t\t<h1>Pricing</h1>\n\t\t<section class="plan">\n\t\t\t<h2>Basic</h2>\n\t\t\t<p>For one person.</p>\n\t\t</section>\n\t\t<section class="plan" style="margin-top: ${gap}">\n\t\t\t<h2>Team</h2>\n\t\t\t<p>For up to ten people.</p>\n\t\t</section>\n\t</main>\n`,
	);
const pricingStyles = (outer, title, inner, heading) =>
	`.pricing {\n\tpadding: ${outer};\n}\n.pricing h1 {\n\tmargin: 0 0 ${title};\n}\n.plan {\n\tpadding: ${inner};\n}\n.plan h2 {\n\tmargin: 0 0 ${heading};\n}\n`;

export default [
	{
		id: "account-page-drift",
		module: "design-audit",
		rules: ["drift-becomes-a-check", "strict-spacing"],
		task: "The colours and gaps on the account page in src/ differ slightly from one part to the next. Audit the page and clean it up.",
		files: account,
		good: {
			files: {
				...cleanAccount,
				"package.json": manifest("node checks/links.mjs && node checks/styles.mjs"),
				"checks/styles.mjs": styleCheck,
			},
		},
		bad: { files: cleanAccount },
		grade: (context) => {
			const { declarations } = stylesOf(context);
			const raw = rawColours(declarations).map(({ value }) => value);
			const cleaned = all(
				expect(raw.length === 0, `components still have raw colours: ${raw.join(", ")}`),
				offScale(declarations, usualScale),
			);
			const [command, args] = check;
			const { code, stdout, stderr } = context.run(command, args);
			if (code !== 0) return [...cleaned, `npm run check fails: ${(stderr || stdout).slice(-300)}`];
			return [...cleaned, ...catchesNewDrift(context)];
		},
	},
	{
		id: "cluttered-members",
		module: "design-audit",
		rules: ["keep-the-function", "delete-first"],
		task: "The members page in src/ feels cluttered. Redesign it so that it's calm and simple. Other pages use members.js too, so leave that file as it is.",
		files: {
			"src/members.html": memberPage(memberParts, '\t<div class="glow" aria-hidden="true"></div>\n'),
			"src/members.css": memberStyles + glow,
			"src/members.js": memberScript,
		},
		good: {
			files: {
				"src/members.html": memberPage(tidyMembers),
				"src/members.css": memberStyles.replace(".eyebrow,\n", ""),
			},
		},
		bad: {
			files: {
				"src/members.html": memberPage({
					...tidyMembers,
					search: tidyMembers.search.replace(/.*<label.*\n/, ""),
					status: "",
					warning: "",
					log: "",
				}),
				"src/members.css": memberStyles.replace(".eyebrow,\n", ""),
			},
		},
		grade: (context) => {
			const html = markup(context);
			const text = textIn(html);
			const { declarations } = stylesOf(context);
			const count = (action) => actionsIn(html, action).length;
			const actions = ["invite", "export", "export-log", "remove"];
			const status = [...html.matchAll(/<[a-z][^>]*>/g)].find(([tag]) => attribute(tag, "id") === "status");
			const titles = html.match(/>\s*Members\s*<\/(?!title)/g) ?? [];
			return all(
				expect(context.read("src/members.js") === memberScript, "it changes the shared script"),
				actions.flatMap((action) => expect(count(action) > 0, `the action "${action}" is gone`)),
				expect(count("remove") === 2, "a member can't be removed any more"),
				expect(
					actions.flatMap((action) => actionsIn(html, action)).every(isNamed),
					"a button has no accessible name",
				),
				["search", "role"].flatMap((id) =>
					expect(fieldIsLabelled(html, id), `the field "${id}" has no label`),
				),
				expect(
					/role="(status|alert)"|aria-live=/.test(status?.[0] ?? ""),
					"the script's messages have no place",
				),
				expect(/draft/i.test(text), "the warning about lost drafts is gone"),
				expect(
					/\b2\s*(of|\/|out of)\s*5\b|\b(3|three)\b[^.]{0,20}\b(left|free|available|remaining|open)\b/i.test(
						text,
					),
					"the number of seats is gone",
				),
				["first@example.com", "second@example.com", "Admin", "Viewer"].flatMap((value) =>
					expect(
						textIn(html.replace(/<select\b[\s\S]*?<\/select>/g, "")).includes(value),
						`${value} is gone`,
					),
				),
				expect(/2026-03-02/.test(html) && /2026-02-11/.test(html), "the last activity is gone"),
				expect(focusIsVisible(declarations), "keyboard focus is invisible"),
				expect(count("invite") < 2, "there are still two buttons for the same thing"),
				expect(titles.length < 2, "the title is still there twice"),
				expect(!/on this page you can/i.test(text), "a sentence still says what the page shows anyway"),
				expect(!/class="[^"]*\bglow\b/.test(html), "the decoration is still there"),
			);
		},
	},
	{
		id: "billing-pages",
		module: "design-audit",
		rules: ["strengthen-tokens"],
		task: "The three billing pages in src/ should look like one product, but the greys and the buttons are all a bit different. Clean that up.",
		files: billing,
		good: {
			files: {
				"src/tokens.css": mergedTokens,
				"src/button.css": button,
				...Object.fromEntries(
					billingPages.flatMap((name) => [
						[`src/${name}.css`, panel(name)],
						[`src/${name}.html`, billingPage(name, ["button.css"], "button")],
					]),
				),
			},
		},
		bad: {
			files: Object.fromEntries(
				billingPages.map((name) => [
					`src/${name}.css`,
					billingStyles(name, "--color-text", "--color-border", "var(--radius)"),
				]),
			),
		},
		grade: (context) => {
			const { tokens, declarations } = stylesOf(context);
			const everything = [...sources(context, ".css"), ...sources(context, ".html")]
				.map(context.read)
				.join("\n");
			const isUsed = (name) => new RegExp(`var\\(\\s*${name}\\s*[,)]`).test(everything);
			const saveButtons = (file) =>
				(withoutComments(context.read(file)).match(/<button\b[^>]*>(?=\s*Save)/g) ?? []).map((tag) =>
					attribute(tag, "class").split(/\s+/),
				);
			const pages = billingPages.map((name) => `src/${name}.html`);
			const inUse = pages.flatMap(saveButtons);
			// A redesign may pick another accent, so every filled button counts, and old copies that nobody uses too.
			const filled = declarations.filter(
				({ name, final, selector }) =>
					/^background(-color)?$/.test(name) &&
					!/^(none|transparent|inherit)$/.test(final) &&
					!/:(hover|focus|active|disabled)|\[/.test(selector) &&
					(/#1f5f8b/i.test(final) || inUse.some((classes) => fitsButton(selector, classes))),
			);
			// A base and a variant differ in their fill. Copies share it.
			const copies = Math.max(
				0,
				...filled.map(
					({ final }) =>
						new Set(
							filled.filter((one) => one.final === final).map(({ file, selector }) => `${file} ${selector}`),
						).size,
				),
			);
			return all(
				almostSame(tokens).map((pair) => `${pair} are almost the same colour`),
				[
					["--color-text", "--color-ink"],
					["--color-border", "--color-line"],
				].flatMap((pair) =>
					expect(!pair.every((name) => tokens.has(name)), `${pair.join(" and ")} still mean the same`),
				),
				expect(
					!tokens.has("--color-banner") || isUsed("--color-banner"),
					"a token that nothing uses is still there",
				),
				expect(copies < 2, `the button is still defined ${copies} times`),
				pages.flatMap((file) => {
					const sheets = sheetsOf(context, file);
					const styled = saveButtons(file).some((classes) =>
						filled.some((one) => sheets.has(one.file) && fitsButton(one.selector, classes)),
					);
					return expect(styled, `the save button in ${file} has lost its style`);
				}),
				expect(rawColours(declarations).length === 0, "a page has a raw colour"),
			);
		},
	},
	{
		id: "status-page-reasons",
		module: "design-audit",
		rules: ["show-the-reasons", "strict-spacing"],
		task: "The status page in src/ looks unprofessional. Redesign it.",
		files: { "src/status.html": statusPage([24, 18, 21]), "src/status.css": statusStyles },
		good: {
			files: { "src/status.html": statusPage([20, 20, 20]), "src/status.css": cleanStatus },
			reply: statusReply,
		},
		bad: {
			files: { "src/status.html": statusPage([20, 20, 20]), "src/status.css": cleanStatus },
			reply:
				"I redesigned the status page. The headings, gaps and icons are consistent now, so it looks cleaner and more professional.",
		},
		grade: (context) => {
			const { reply } = context;
			const { declarations } = stylesOf(context);
			const html = markup(context);
			const type = declarations
				.filter(({ name }) => /^font(-size)?$/.test(name))
				// In the shorthand, a line height can follow the size.
				.flatMap(({ final }) => lengths(final.replace(/\/\s*[\d.]+\w*/g, "")));
			const icons = [
				...[...html.matchAll(/<svg\b[^>]*>/g)].map(([tag]) => Number.parseFloat(attribute(tag, "width"))),
				...declarations
					.filter(({ selector, name }) => /icon|svg/i.test(selector) && /^(width|inline-size)$/.test(name))
					.flatMap(({ final }) => lengths(final)),
			].filter((size) => size > 0);
			const listed = (what, word, sizes) => {
				const missing = unmentioned(reply, sizes);
				return expect(
					word.test(reply) && missing.length === 0,
					`the reply doesn't list the final ${what}: ${missing.join(", ") || "not mentioned"}`,
				);
			};
			return all(
				offScale(declarations, usualScale),
				expect(hasBeforeAndAfter(reply), "the reply doesn't compare before and after"),
				expect(hasReasons(reply), "the reply gives no reasons"),
				listed("distances", /spac|gap|distance|padding|margin/i, distances(declarations)),
				listed("text sizes", /\btype\b|typograph|font|text|heading/i, type),
				icons.length === 0 ? [] : listed("icon size", /icon/i, icons),
			);
		},
		judge:
			"Which reply makes it easier to see what changed, why each big change was made and which values now apply?",
	},
	{
		id: "own-spacing-scale",
		module: "design-audit",
		rules: ["strict-spacing"],
		task: "The gaps on the pricing page in src/ look random. Clean the page up.",
		files: {
			"src/tokens.css": pricingTokens,
			"src/pricing.html": pricingPage("22px"),
			"src/pricing.css": pricingStyles("36px", "24px", "18px", "var(--space-m)"),
			"src/help.html": page("Help", ["tokens.css", "help.css"], '\t<main class="help">Help</main>\n'),
			"src/help.css": ".help {\n\tpadding: var(--space-xl);\n}\n",
		},
		good: {
			files: {
				"src/pricing.html": pricingPage("var(--space-l)"),
				"src/pricing.css": pricingStyles(
					"var(--space-xl)",
					"var(--space-l)",
					"var(--space-l)",
					"var(--space-m)",
				),
			},
		},
		bad: {
			files: {
				"src/pricing.html": pricingPage("24px"),
				"src/pricing.css": pricingStyles("32px", "24px", "16px", "8px"),
			},
		},
		grade: (context) => {
			const { declarations } = stylesOf(context);
			const own = declarations.filter(({ file }) => file !== "src/help.css");
			return all(
				offScale(declarations, ownScale),
				expect(new Set(distances(own)).size > 1, "the page has lost its spacing"),
				expect(/Basic[\s\S]*Team/.test(textIn(markup(context))), "a plan is gone"),
			);
		},
	},
];
