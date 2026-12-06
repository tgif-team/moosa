export type RowTrack = {
	known: ReadonlySet<string>;
	grown: ReadonlySet<string>;
};

export function trackRows(
	prev: RowTrack | null,
	ids: readonly string[],
	settled: boolean,
): RowTrack {
	if (prev === null) return { known: new Set(ids), grown: new Set() };
	if (!settled)
		return { known: new Set([...prev.known, ...ids]), grown: prev.grown };
	const fresh = ids.filter((id) => !prev.known.has(id));
	return {
		known: new Set([...prev.known, ...fresh]),
		grown: new Set([...prev.grown, ...fresh]),
	};
}
