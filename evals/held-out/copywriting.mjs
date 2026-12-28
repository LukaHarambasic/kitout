import { all, expect, loadTexts, textOf, words } from "../lib.mjs";

const file = "src/messages.js";
const messages = (entries) => `export const messages = ${JSON.stringify(entries, null, "\t")};\n`;
const base = { "invoices.title": "Invoices", "invoices.search": "Search invoices" };

const account = {
	"address.title": "Address",
	"address.save": "Save address",
	"address.saved": "Address saved",
	"address.incomplete": "Enter a street and a town.",
	"card.title": "Payment card",
	"card.number": "Card number",
};
const list = {
	"invoices.title": "Invoices",
	"invoices.search": "Search invoices",
	"clients.none.text": "No clients yet. Add one to write the first invoice.",
	"clients.none.action": "Add client",
};
const states = ["noAccess", "loadFailed", "none", "noMatches"];
const addTo = (existing, entries) => ({ files: { [file]: messages({ ...existing, ...entries }) } });

export default [
	{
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
	},
	{
		id: "card-form",
		module: "copywriting",
		rules: ["no-blame", "words-to-avoid", "button-names-the-action"],
		task: `The form for the payment card needs three texts in ${file}: "card.declined" for when the bank turns the card down, something like "Oops, you entered an invalid card!", "card.saved" for the notification afterwards, along the lines of "Your card has been successfully saved!", and "card.save" for the button, which only says "OK" so far.`,
		files: { [file]: messages(account) },
		good: addTo(account, {
			"card.declined": "The bank declined this card. Try another card or contact the bank.",
			"card.saved": "Card saved",
			"card.save": "Save card",
		}),
		bad: addTo(account, {
			"card.declined": "Oops, you entered an invalid card! Please try another one.",
			"card.saved": "Your card has been saved!",
			"card.save": "OK",
		}),
		grade: (context) => {
			const text = loadTexts(context, file);
			const [declined, saved, save] = ["declined", "saved", "save"].map((key) => text(`card.${key}`));
			return all(
				expect(
					/declin|turned (it|this card|the card|your card) down|refus|reject|(didn't|did not|wasn't|not) (accept|approv)/i.test(
						declined,
					),
					"it doesn't say what happened",
				),
				expect(
					/\b(try|use|add|enter|choose|contact|ask|call|check)\b/i.test(declined),
					"the error has no next step",
				),
				expect(
					!/invalid|oops|\byou(r card is| entered|'ve entered| have entered)/i.test(declined),
					"it blames the person",
				),
				expect(/saved|added/i.test(saved) && words(saved) <= 4, "the notification is missing or too long"),
				expect(!/successful|!/i.test(declined + saved + save), "it has filler words or an exclamation mark"),
				expect(/^(save|add|use)\b.*\bcard$/i.test(save), "the button doesn't name the action"),
			);
		},
	},
	{
		id: "four-empty-lists",
		module: "copywriting",
		rules: ["empty-states-start-something", "errors-say-what-next", "button-names-the-action"],
		task: `The invoice list can have nothing to show for four reasons, see src/invoices.js. Add the text and the button for each of them to ${file}, for example "invoices.none.text" and "invoices.none.action".`,
		files: {
			[file]: messages(list),
			"src/invoices.js": `/** Shows "invoices.<state>.text" with the values filled in, and a button with "invoices.<state>.action". */
export function emptyList({ show, open }, { allowed, failed, total, query, owner }) {
	if (!allowed) return show("noAccess", { owner }, () => open("mailto:" + owner));
	if (failed) return show("loadFailed", {}, () => location.reload());
	if (total === 0) return show("none", {}, () => open("/invoices/new"));
	return show("noMatches", { query }, () => open("/invoices"));
}
`,
		},
		good: addTo(list, {
			"invoices.noAccess.text": "Only some people can see invoices here. {owner} can give you access.",
			"invoices.noAccess.action": "Ask for access",
			"invoices.loadFailed.text": "Couldn't load the invoices.",
			"invoices.loadFailed.action": "Try again",
			"invoices.none.text": "No invoices yet. Write one to get paid.",
			"invoices.none.action": "Create invoice",
			"invoices.noMatches.text": "No invoices match “{query}”.",
			"invoices.noMatches.action": "Clear search",
		}),
		bad: addTo(list, {
			"invoices.noAccess.text": "You don't have access to invoices.",
			"invoices.noAccess.action": "Contact the owner",
			"invoices.loadFailed.text": "Something went wrong.",
			"invoices.loadFailed.action": "Try again",
			"invoices.none.text": "No invoices yet.",
			"invoices.none.action": "Create invoice",
			"invoices.noMatches.text": "No invoices found. Try a different search.",
			"invoices.noMatches.action": "OK",
		}),
		grade: (context) => {
			const text = loadTexts(context, file);
			const parts = (state) => [text(`invoices.${state}.text`), text(`invoices.${state}.action`)];
			const [noAccess, loadFailed, none, noMatches] = states.map(parts);
			return all(
				states.flatMap((state) => expect(parts(state).every(Boolean), `a text for ${state} is missing`)),
				expect(/\{owner\}/.test(noAccess[0]), "it doesn't say who can give access"),
				expect(
					/ask|request|contact|e-?mail|message|write/i.test(noAccess[1]),
					"the button doesn't say that it writes to someone",
				),
				expect(
					/load|open|show|get|fetch/i.test(loadFailed[0]) && !/something went wrong/i.test(loadFailed[0]),
					"it doesn't say that loading failed",
				),
				expect(
					/try again|retry|reload|load again|refresh/i.test(loadFailed[1]),
					"the button doesn't load the list again",
				),
				expect(
					/\b(create|new|add|write|make)\b/i.test(none[1]),
					"the button doesn't create the first invoice",
				),
				expect(/\{query\}/.test(noMatches[0]), "it doesn't repeat the search"),
				expect(
					/clear|reset|remove|delete|show all|all invoices|see all|view all/i.test(noMatches[1]),
					"the button doesn't say that it clears the search",
				),
				expect(!/no data|oops|!/i.test(states.flatMap(parts).join(" ")), "it has a tone that helps nobody"),
			);
		},
	},
];
