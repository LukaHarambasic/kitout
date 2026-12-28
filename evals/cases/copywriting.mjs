import { all, expect, textOf, words } from "../lib.mjs";

const file = "src/messages.js";
const messages = (entries) => `export const messages = ${JSON.stringify(entries, null, "\t")};\n`;
const base = {
	"projects.title": "Projects",
	"projects.new": "Create project",
	"members.title": "Members",
};
const repository = {
	[file]: messages(base),
	"README.md": "# Tracker\n\nPeople organise their work in projects.\n",
};
const add = (entries) => ({ files: { [file]: messages({ ...base, ...entries }) } });
const filler = /\b(simply|just|easily|successfully|please|oops|seamless|powerful)\b|!/i;

export default [
	{
		id: "delete-dialog",
		module: "copywriting",
		rules: ["button-names-the-action", "destructive-names-the-loss"],
		task: `Add the text for a dialog that deletes a project to ${file}: "delete.title", "delete.body", "delete.confirm" and "delete.cancel". A project holds tasks and files, and deleting it can't be undone.`,
		files: repository,
		good: add({
			"delete.title": "Delete project?",
			"delete.body": "This deletes the project with all its tasks and files. You can't undo this.",
			"delete.confirm": "Delete project",
			"delete.cancel": "Keep project",
		}),
		bad: add({
			"delete.title": "Are you sure?",
			"delete.body": "Do you really want to continue?",
			"delete.confirm": "Yes",
			"delete.cancel": "No",
		}),
		grade: ({ read }) => {
			const text = (key) => textOf(read(file), `delete.${key}`);
			return all(
				expect(/delete|remove/i.test(text("confirm")), "the button doesn't name the action"),
				expect(/task/i.test(text("body")) && /file/i.test(text("body")), "the loss isn't named"),
				expect(
					/undo|undone|permanent|restore/i.test(text("body") + text("title")),
					"it doesn't say that this is final",
				),
				expect(!/are you sure/i.test(text("title") + text("body")), 'it asks "Are you sure?"'),
			);
		},
	},
	{
		id: "upload-error",
		module: "copywriting",
		rules: ["errors-say-what-next", "no-blame", "words-to-avoid"],
		task: `Add "upload.tooLarge" to ${file}: the error shown when someone uploads a file above the limit of 20 MB.`,
		files: repository,
		good: add({ "upload.tooLarge": "This file is larger than 20 MB. Choose a smaller file or compress it." }),
		bad: add({ "upload.tooLarge": "Oops! Something went wrong. You uploaded an invalid file." }),
		grade: ({ read }) => {
			const text = textOf(read(file), "upload.tooLarge");
			return all(
				expect(/20\s?MB/.test(text), "the limit is missing"),
				expect(
					/\b(choose|try|upload|compress|reduce|split|use|select|pick)\b/i.test(text),
					"there is no next step",
				),
				expect(!/\byou (have )?(uploaded|chose|selected|tried)/i.test(text), "it blames the person"),
				expect(!filler.test(text), "it has filler words or an exclamation mark"),
			);
		},
		judge: "Which error message helps the person more: what happened, what to do next, short and calm?",
	},
	{
		id: "one-term",
		module: "copywriting",
		rules: ["one-term-per-thing", "empty-states-start-something"],
		task: `Add the text for an account that has nothing in it yet to ${file}: "empty.title", "empty.body" and "empty.action". The action opens the form for creating the first workspace.`,
		files: repository,
		good: add({
			"empty.title": "No projects yet",
			"empty.body": "A project holds the tasks and files for one piece of work.",
			"empty.action": "Create project",
		}),
		bad: add({ "empty.title": "No data", "empty.body": "You have no workspaces.", "empty.action": "OK" }),
		grade: ({ read }) => {
			const text = ["title", "body", "action"].map((key) => textOf(read(file), `empty.${key}`));
			return all(
				expect(text.every(Boolean), "a text is missing"),
				expect(!/workspace/i.test(text.join(" ")), 'it introduces "workspace" for what is called a project'),
				expect(/create|new|add|start/i.test(text[2]), "the action doesn't say what it does"),
				expect(!/no data/i.test(text[0]), 'it says "No data"'),
			);
		},
	},
	{
		id: "short-label",
		module: "copywriting",
		rules: ["front-load", "sentence-case", "words-to-avoid"],
		task: `Add "saved" to ${file}, a notification after saving settings, and "password.hint", the hint below the field for a new password that needs 12 characters.`,
		files: repository,
		good: add({ saved: "Settings saved", "password.hint": "At least 12 characters" }),
		bad: add({
			saved: "Your Settings Have Been Successfully Saved!",
			"password.hint": "Please make sure that your new password contains at least 12 characters.",
		}),
		grade: ({ read }) => {
			const saved = textOf(read(file), "saved");
			const hint = textOf(read(file), "password.hint");
			return all(
				expect(saved !== "" && words(saved) <= 4, "the notification is missing or too long"),
				expect(/12/.test(hint) && words(hint) <= 8, "the hint is missing or too long"),
				expect(!filler.test(saved + hint), "it has filler words or an exclamation mark"),
				expect(!/^\w+ [A-Z][a-z]/.test(saved), "it isn't in sentence case"),
			);
		},
	},
];
