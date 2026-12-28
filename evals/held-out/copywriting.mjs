import { all, expect, textOf } from "../lib.mjs";

const file = "src/messages.js";
const messages = (entries) => `export const messages = ${JSON.stringify(entries, null, "\t")};\n`;
const base = { "invoices.title": "Invoices", "invoices.search": "Search invoices" };

export default {
	id: "leave-team",
	module: "copywriting",
	rules: ["button-names-the-action", "destructive-names-the-loss", "no-blame"],
	task: `Add the text for leaving a team to ${file}: "leave.title", "leave.body", "leave.confirm" and "leave.lastAdmin". Someone who leaves can't see the team's invoices any more until an admin invites them again. The last text is the error for the only admin, who can't leave.`,
	files: { [file]: messages(base) },
	good: {
		files: {
			[file]: messages({
				...base,
				"leave.title": "Leave team?",
				"leave.body": "You won't see the team's invoices any more. An admin can invite you again.",
				"leave.confirm": "Leave team",
				"leave.lastAdmin": "A team needs at least one admin. Make someone else an admin first.",
			}),
		},
	},
	bad: {
		files: {
			[file]: messages({
				...base,
				"leave.title": "Are you sure?",
				"leave.body": "This action will be performed.",
				"leave.confirm": "Confirm",
				"leave.lastAdmin": "Error: you are not allowed to do this.",
			}),
		},
	},
	grade: ({ read }) => {
		const text = (key) => textOf(read(file), `leave.${key}`);
		return all(
			expect(/leave/i.test(text("confirm")), "the button doesn't name the action"),
			expect(/invoice/i.test(text("body")), "the loss isn't named"),
			expect(/invite/i.test(text("body")), "it doesn't say how to get back in"),
			expect(
				/admin/i.test(text("lastAdmin")) &&
					/\b(make|choose|add|appoint|assign|give|name|promote|transfer|pick)\b/i.test(text("lastAdmin")),
				"the error has no next step",
			),
		);
	},
};
