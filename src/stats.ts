export type Verdict = "gain" | "regression" | "unclear";

/** Wilson interval for a share. Behaves well with few runs and with shares of 0 or 1. */
function wilson(passed: number, total: number): [number, number] {
	const z = 1.96;
	const share = passed / total;
	const scale = 1 + z ** 2 / total;
	const center = (share + z ** 2 / (2 * total)) / scale;
	const margin = (z / scale) * Math.sqrt((share * (1 - share)) / total + z ** 2 / (4 * total ** 2));
	return [center - margin, center + margin];
}

export interface Comparison {
	verdict: Verdict;
	/** Difference in pass rate, with rule minus without. */
	difference: number;
	low: number;
	high: number;
}

/** Newcombe's 95% interval for the difference. Unclear means the interval includes zero. */
export function compareRates(withRule: boolean[], without: boolean[]): Comparison {
	if (withRule.length === 0 || without.length === 0) {
		return { verdict: "unclear", difference: 0, low: -1, high: 1 };
	}
	const count = (runs: boolean[]): number => runs.filter(Boolean).length;
	const a = count(withRule) / withRule.length;
	const b = count(without) / without.length;
	const [lowA, highA] = wilson(count(withRule), withRule.length);
	const [lowB, highB] = wilson(count(without), without.length);
	const difference = a - b;
	const low = difference - Math.sqrt((a - lowA) ** 2 + (highB - b) ** 2);
	const high = difference + Math.sqrt((highA - a) ** 2 + (b - lowB) ** 2);
	return { verdict: low > 0 ? "gain" : high < 0 ? "regression" : "unclear", difference, low, high };
}

/** Two-sided sign test on blind comparisons. Ties don't count. */
export function comparePairs(wins: number, losses: number): Verdict {
	const total = wins + losses;
	let tail = 0;
	let ways = 1;
	for (let index = 0; index <= Math.min(wins, losses); index += 1) {
		tail += ways;
		ways = (ways * (total - index)) / (index + 1);
	}
	if (total === 0 || (2 * tail) / 2 ** total >= 0.05) return "unclear";
	return wins > losses ? "gain" : "regression";
}
