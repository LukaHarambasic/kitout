/** Decision records of kitout itself: why a rule was added, changed or removed. */
export interface DecisionRecord {
	number: number;
	file: string;
	title: string;
	fields: Map<string, string>;
	changes: { module: string; id: string; type: string }[];
	mayBreakBuilds: boolean;
}

/** Reads "Key: value" lines. A line without a key continues the value above it. */
export function parseFields(text: string): Map<string, string> {
	const fields = new Map<string, string>();
	let key: string | undefined;
	for (const line of text.split("\n")) {
		const match = /^([A-Z][A-Za-z ]{1,24}): ?(.*)$/.exec(line);
		if (match?.[1] !== undefined) {
			key = match[1].toLowerCase();
			fields.set(key, (match[2] ?? "").trim());
		} else if (key !== undefined && line.trim() !== "") {
			fields.set(key, `${fields.get(key) ?? ""} ${line.trim()}`.trim());
		}
	}
	return fields;
}

export function parseRecord(text: string, file: string): DecisionRecord {
	const [heading = "", ...body] = text.split("\n");
	const match = /^# (\d{4}): (.+)$/.exec(heading);
	const fields = parseFields(body.join("\n"));
	const changes = (fields.get("changes") ?? "")
		.split(";")
		.map((change) => /^\s*([a-z0-9-]+)\/([a-z0-9-]+|\*),\s*([a-z]+)\s*$/.exec(change))
		.filter((change) => change !== null)
		.map((change) => ({ module: change[1] ?? "", id: change[2] ?? "", type: change[3] ?? "" }));
	return {
		number: Number(match?.[1] ?? Number.NaN),
		file,
		title: match?.[2] ?? "",
		fields,
		changes,
		mayBreakBuilds: fields.get("may break builds")?.toLowerCase() === "yes",
	};
}
