import type { MoosaMessage } from "@moosa/shared";

export type Shown = { message: MoosaMessage; live: boolean };
export type CardState = {
	shown: Shown | null;
	open: boolean;
	dismissed: ReadonlySet<string>;
};
export type CardEvent =
	| { type: "latest"; latest: Shown | null }
	| { type: "dismiss" }
	| { type: "closed"; latest: Shown | null };

export const NEW_CARD: CardState = {
	shown: null,
	open: true,
	dismissed: new Set(),
};

const fresh = (latest: Shown | null, dismissed: ReadonlySet<string>) =>
	latest && !dismissed.has(latest.message.id) ? latest : null;

export function moosaCardStep(state: CardState, event: CardEvent): CardState {
	switch (event.type) {
		case "latest": {
			if (!state.open) return state;
			const next = fresh(event.latest, state.dismissed);
			if (!state.shown) return next ? { ...state, shown: next } : state;
			if (event.latest === null) return { ...state, open: false };
			if (event.latest.message.id === state.shown.message.id) return state;
			return next ? { ...state, open: false } : state;
		}
		case "dismiss":
			if (!state.shown) return state;
			return {
				...state,
				open: false,
				dismissed: new Set([...state.dismissed, state.shown.message.id]),
			};
		case "closed":
			return {
				...state,
				open: true,
				shown: fresh(event.latest, state.dismissed),
			};
	}
}
