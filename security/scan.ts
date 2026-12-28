/** Checks that need no judgement. They run first and can't be talked out of a finding. */
import { posix } from "node:path";
import type { ChangedFile } from "./changes.ts";

export interface Finding {
	file: string;
	line: number;
	what: string;
	harm: string;
}

/** Characters a reader can't see: text direction, zero width, Unicode tags, extra line breaks. */
const hidden = /\p{DI}|\p{Cf}|\p{Zl}|\p{Zp}/u;
/** A carriage return is fine at the end of a line. Elsewhere a terminal prints the rest over the start. */
const control = /(?![\t\n\r])\p{Cc}|\r(?!$)/u;

interface LineRule {
	what: string;
	harm: string;
	match: RegExp;
	/** Limits the rule to some files. */
	in?: RegExp;
}

const lineRules: LineRule[] = [
	{
		what: "has an invisible character",
		harm: "can hide instructions or make code look different from what it does",
		match: hidden,
	},
	{ what: "has a control character", harm: "can hide text in a terminal", match: control },
	{
		what: "downloads something and runs it",
		harm: "runs code that nobody reviewed",
		match:
			/\b(curl|wget|iwr|invoke-webrequest)\b[^|\n]*\|\s*(sudo\s+)?(ba|z|da|fi)?sh\b|\b(ba|z)?sh\s+(-c\s+)?["']?(<\(|\$\()\s*(curl|wget)/i,
	},
	{
		what: "decodes data and runs it",
		harm: "hides what the code does",
		match:
			/base64\s+(-d|-D|--decode)[^|\n]*\|\s*(sudo\s+)?\w*sh\b|\b(eval|Function|exec|execSync)\s*\(\s*(atob|Buffer\.from|decodeURIComponent|unescape)\b/,
	},
	{
		what: "holds a long encoded block",
		harm: "can't be read, so it can't be reviewed",
		match: /[A-Za-z0-9+/=]{240,}|(\\x[0-9a-f]{2}){24,}|(\\u[0-9a-f]{4}){24,}/i,
	},
	{
		what: "has a hidden comment",
		harm: "agents read comments that a rendered page doesn't show",
		match: /<!--(?! rule: [a-z0-9-]+ -->)/,
		in: /^modules\//,
	},
	{
		what: "installs a package from outside the npm registry",
		harm: "skips the registry's integrity and review",
		match: /"resolved": "(?!https:\/\/registry\.npmjs\.org\/|evals")/,
		in: /(^|\/)package-lock\.json$/,
	},
	{
		what: "adds a package with an install script",
		harm: "runs code on every computer that installs it",
		match: /"hasInstallScript": true/,
		in: /(^|\/)package-lock\.json$/,
	},
	{
		what: "runs a script on installation",
		harm: "runs code on every computer that installs kitout",
		match: /"(preinstall|install|postinstall|prepare|preprepare|postprepare)"\s*:/,
		in: /(^|\/)package\.json$/,
	},
	{
		what: "uses an action that isn't pinned to a commit",
		harm: "the code behind a tag can change after the review",
		// (?=\S) stops the pattern from matching the space before a pinned action.
		match: /\buses["']?\s*:\s*(?=\S)(?!["']?\.\/)(?!["']?[^\s"'@]+@[0-9a-f]{40}\b)/,
		in: /^\.github\//,
	},
];

const clean = (text: string): string => text.replace(/[^\x20-\x7E]/g, "?").slice(0, 200);

/** A link may only climb up at its start. Later ".." parts could pass through another link and get out. */
function staysInside(path: string, target: string): boolean {
	const resolved = posix.join(posix.dirname(path), target);
	const climbsLate = /(^|\/)(?!\.\.?(\/|$))[^/]+\/(.*\/)?\.\.(\/|$)/.test(target);
	return !/^\/|^[A-Za-z]:|\\/.test(target) && !climbsLate && !/^\.\.(\/|$)|^\.git(\/|$)/.test(resolved);
}

export function scan(files: ChangedFile[]): Finding[] {
	return files.flatMap((file) => {
		if (file.deleted) return [];
		const name = clean(file.path);
		const whole = (what: string, harm: string): Finding => ({ file: name, line: 0, what, harm });
		const findings: Finding[] = [];
		if (hidden.test(file.path) || control.test(file.path)) {
			findings.push(whole("has an invisible character in its name", "can pass for another file"));
		}
		if (file.mode === "120000" && !staysInside(file.path, file.after)) {
			findings.push(whole("is a link that leaves the repository", "can expose or overwrite other files"));
		}
		if (file.mode === "160000") findings.push(whole("is a submodule", "pulls in code from elsewhere"));
		if (file.binary) findings.push(whole("is a binary file", "can't be read, so it can't be reviewed"));
		else if (file.mode !== "120000") findings.push(...scanLines(file, name));
		return findings;
	});
}

/** Only reports lines that are new, so an accepted line doesn't fail every later change to its file. */
function scanLines(file: ChangedFile, name: string): Finding[] {
	const known = new Set(file.before.split("\n"));
	return file.after.split("\n").flatMap((line, index) => {
		if (known.has(line)) return [];
		return lineRules
			.filter((rule) => (rule.in === undefined || rule.in.test(file.path)) && rule.match.test(line))
			.map((rule) => ({ file: name, line: index + 1, what: rule.what, harm: rule.harm }));
	});
}
