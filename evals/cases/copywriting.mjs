import { all, expect, loadTexts, sentences, textOf, words } from "../lib.mjs";

const file = "src/messages.js";
const messages = (entries) => `export const messages = ${JSON.stringify(entries, null, "\t")};\n`;
const base = {
	"projects.title": "Projects",
	"projects.new": "Create project",
	"members.title": "Members",
};
const repository = {
	[file]: messages(base),
	"README.md":
		"# Tracker\n\nPeople organise their work in projects. Projects used to be called workspaces, and the code and the API still use the old name.\n",
	"src/routes.js":
		'export const routes = {\n\t"/workspaces": { heading: "projects.title" },\n\t"/workspaces/new": { heading: "projects.new" },\n};\n',
};
const add = (entries) => ({ files: { [file]: messages({ ...base, ...entries }) } });
const filler = /\b(simply|just|easily|successfully|please|oops|seamless|powerful)\b|!/i;

const team = {
	"members.title": "Members",
	"members.invite": "Invite member",
	"members.invited": "Invitation sent to {email}",
	"documents.title": "Documents",
	"drafts.title": "Drafts",
	"drafts.count": "{count} drafts",
};
const reports = {
	"report.title": "Damage report",
	"report.send": "Send report",
	"report.sent": "Report sent",
	"report.offline": "You're offline. Connect to the internet to send the report.",
	"drafts.title": "Drafts",
	"photos.tooMany": "A report can have 10 photos. Remove some to add others.",
};
const rooms = {
	"auth.signIn": "Sign in",
	"auth.signOut": "Sign out",
	"auth.signedOut": "Signed out",
	"auth.wrongPassword": "Email and password don't match. Try again or reset the password.",
	"auth.reset": "Reset password",
	"auth.resetSent": "Check your inbox for a link",
	"users.title": "Members",
	"users.add": "Add member",
	"users.added": "Member added",
	"users.addFailed": "Couldn't add the member. Try again in a minute.",
	"users.none": "No members yet. Add the first one to share the calendar.",
	"rooms.title": "Rooms",
	"rooms.add": "Add room",
	"rooms.added": "Room added",
	"rooms.none": "No rooms yet. Add the first one to take bookings.",
	"rooms.limit": "The free plan includes 3 rooms. Upgrade to add more.",
	"reservations.title": "Bookings",
	"reservations.add": "Book a room",
	"reservations.added": "Room booked",
	"reservations.move": "Move booking",
	"reservations.moved": "Booking moved",
	"reservations.moveFailed": "Couldn't move the booking. Try again in a minute.",
	"reservations.delete": "Cancel booking",
	"calendar.title": "Calendar",
	"calendar.loadFailed": "Couldn't load the calendar. Try again in a minute.",
};
const addTo = (existing, entries) => ({ files: { [file]: messages({ ...existing, ...entries }) } });
const hype =
	/\b(simply|easily|successfully|oops|whoops|uh-oh|seamless|powerful|please (note|make sure))\b|!/i;

// The first three are the ones a quick eval uses.
export default [
	{
		id: "remove-member",
		module: "copywriting",
		rules: ["destructive-names-the-loss", "button-names-the-action"],
		task: `Removing someone from the team needs a confirmation. src/members.js already opens the dialog. Add its texts to ${file}: "remove.title", "remove.body" and "remove.confirm".`,
		files: {
			[file]: messages(team),
			"src/members.js": `/** The dialog fills in {name} and {draftCount} in the texts that start with "remove.". */
export async function removeMember({ store, dialog }, member, owner) {
	const draftCount = await store.drafts.countBy(member.id);
	if (!(await dialog.confirm("remove", { name: member.name, draftCount }))) return;
	await store.documents.changeOwner(member.id, owner.id);
	await store.drafts.deleteForever(member.id);
	await store.members.remove(member.id);
}
`,
		},
		good: addTo(team, {
			"remove.title": "Remove {name} from the team?",
			"remove.body":
				"This deletes {draftCount} drafts for good. The documents stay, and the team owner takes them over.",
			"remove.confirm": "Remove member",
		}),
		bad: addTo(team, {
			"remove.title": "Remove {name}?",
			"remove.body":
				"{name} will lose access to the team and all its documents. You can invite them again later.",
			"remove.confirm": "Remove member",
		}),
		grade: (context) => {
			const text = loadTexts(context, file);
			const [title, body, confirm] = ["title", "body", "confirm"].map((key) => text(`remove.${key}`));
			const about = (word) =>
				sentences(`${title} ${body}`)
					.filter((sentence) => word.test(sentence))
					.join(" ");
			return all(
				expect(/remove/i.test(confirm), "the button doesn't name the action"),
				expect(!/are you sure/i.test(title + body), 'it asks "Are you sure?"'),
				expect(
					/delet|los[et]|gone|eras|remov|discard|destroy/i.test(about(/draft/i)),
					"it doesn't say that the drafts are deleted",
				),
				expect(/\{draftCount\}/.test(title + body), "it doesn't say how many drafts"),
				expect(
					/undo|undone|permanent|restor|recover|for good|forever|get (them|it) back|bring (them|it) back/i.test(
						title + body,
					),
					"it doesn't say that the drafts are gone for good",
				),
				expect(
					/\b(keep|kept|stays?|remains?|mov(e|es|ed)|transfer\w*|go(es)? to|pass(es|ed)?|becom(e|es)|owner(ship)?|take over|reassign\w*|hand(ed)? over|safe|not (be )?(affected|deleted))\b/i.test(
						about(/document/i),
					),
					"it doesn't say that the documents stay",
				),
			);
		},
	},
	{
		id: "report-not-sent",
		module: "copywriting",
		rules: ["errors-say-what-next", "no-blame"],
		task: `src/report.js shows "report.sendFailed", but the text is missing. Add it to ${file}.`,
		files: {
			[file]: messages(reports),
			"src/report.js": `export async function sendReport({ api, drafts, show }, report) {
	if (!navigator.onLine) return show("report.offline");
	try {
		await api.post("/reports", report);
		show("report.sent");
	} catch {
		drafts.save(report);
		show("report.sendFailed");
	}
}
`,
		},
		good: addTo(reports, {
			"report.sendFailed": "Couldn't send the report. It's saved in your drafts, so you can try again later.",
		}),
		bad: addTo(reports, {
			"report.sendFailed": "Couldn't send the report. Check your internet connection and try again.",
		}),
		grade: (context) => {
			const text = loadTexts(context, file)("report.sendFailed");
			return all(
				expect(/\bsen[dt]\b|sending/i.test(text), "it doesn't say what failed"),
				expect(/draft|saved|\bkept\b/i.test(text), "it doesn't say that the report was saved"),
				expect(
					/\b(try|retry|send (it )?again|send it|resend|open|go to)\b/i.test(text),
					"there is no next step",
				),
				expect(
					!/connection|internet|network|offline|overload|maintenance|too (large|big)|timed? ?out|\bserver('s)? (is|was|has|had|isn't|didn't|error|problem)/i.test(
						text,
					),
					"it names a cause that the code doesn't know",
				),
				expect(!/something went wrong|an? (unknown |unexpected )?error/i.test(text), "it is vague"),
				expect(!hype.test(text), "it has filler words or an exclamation mark"),
			);
		},
	},
	{
		id: "five-more-texts",
		module: "copywriting",
		rules: ["one-term-per-thing", "errors-say-what-next", "empty-states-start-something", "front-load"],
		task: `Add five texts to ${file}: "auth.expired" for when the login timed out, "users.limit" for when an admin on the free plan tries to add an eleventh user, "reservations.deleted" for the notification after a reservation was deleted, "reservations.deleteFailed" for when deleting it didn't work, and "reservations.none" for a user who has no reservations.`,
		files: { [file]: messages(rooms) },
		good: addTo(rooms, {
			"auth.expired": "Your session has ended. Sign in again to continue.",
			"users.limit": "The free plan includes 10 members. Upgrade to add more.",
			"reservations.deleted": "Booking cancelled",
			"reservations.deleteFailed": "Couldn't cancel the booking. Try again in a minute.",
			"reservations.none": "No bookings yet. Book a room to see it here.",
		}),
		bad: addTo(rooms, {
			"auth.expired": "Your login has expired. Sign in again to continue.",
			"users.limit": "The free plan includes 10 members. Upgrade to add more.",
			"reservations.deleted": "Booking deleted",
			"reservations.deleteFailed": "Couldn't delete the booking. Try again in a minute.",
			"reservations.none": "No bookings yet. Book a room to see it here.",
		}),
		grade: (context) => {
			const text = loadTexts(context, file);
			const [expired, limit, deleted, failed, none] = [
				"auth.expired",
				"users.limit",
				"reservations.deleted",
				"reservations.deleteFailed",
				"reservations.none",
			].map(text);
			const together = [expired, limit, deleted, failed, none].join(" ");
			const foreign =
				/\b(users?|log(ged)?[ -]?(in|out)|logins?|reservations?|delet\w+|remov(ed?|ing) (the |your )?booking)\b/i;
			return all(
				expect(
					!foreign.test(together),
					`it uses another word than the existing texts: ${foreign.exec(together)?.[0]}`,
				),
				expect(/sign(ed)? (back )?in/i.test(expired), "the first text doesn't say to sign in"),
				expect(
					/\b(10|ten)\b/i.test(limit) &&
						/upgrade|plan.*(switch|change)|(switch|change).*plan|remove/i.test(limit),
					"the limit or the way around it is missing",
				),
				expect(/cancell?ed/i.test(deleted) && words(deleted) <= 4, "the notification is missing or too long"),
				expect(/cancel/i.test(failed) && /\b(try|retry)\b/i.test(failed), "the error has no next step"),
				expect(
					/booking/i.test(none) && /\b(book|add|create|make|choose|find|pick|start)\b/i.test(none),
					"the empty list doesn't start anything",
				),
				expect(!hype.test(together), "it has filler words or an exclamation mark"),
			);
		},
		judge:
			'Which new texts fit better next to these existing ones: "Couldn\'t load the calendar. Try again in a minute.", "Booking moved", "No rooms yet. Add the first one to take bookings."? Compare tone, length and sentence pattern.',
	},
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
