// The "Filed as … · Undo" receipts and the sorted-this-visit count (#317),
// kept outside the components: a save refreshes the money screens, and a
// tile emptied by sorting closes, so the receipt has to outlive both.
import { useSyncExternalStore } from "react";

export type StoredReceipt<T> = { id: string; value: T };

type State = { receipts: Map<string, unknown>; done: number };

let state: State = { receipts: new Map(), done: 0 };
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

const emit = (next: State) => {
	state = next;
	for (const l of listeners) l();
};

export const receiptStore = {
	subscribe(l: () => void) {
		listeners.add(l);
		return () => listeners.delete(l);
	},
	get: () => state,
	put(id: string, value: unknown | null) {
		const receipts = new Map(state.receipts);
		if (value === null) receipts.delete(id);
		else receipts.set(id, value);
		emit({ ...state, receipts });
	},
	/** Drops the receipt after `ms`; a later call for the same id restarts it. */
	dropAfter(id: string, ms: number) {
		const old = timers.get(id);
		if (old) clearTimeout(old);
		timers.set(
			id,
			setTimeout(() => {
				timers.delete(id);
				receiptStore.put(id, null);
			}, ms),
		);
	},
	cancelDrop(id: string) {
		const old = timers.get(id);
		if (old) clearTimeout(old);
		timers.delete(id);
	},
	count(change: number) {
		emit({ ...state, done: Math.max(0, state.done + change) });
	},
	/** A fresh visit to the sheet starts the count again. */
	reset() {
		for (const t of timers.values()) clearTimeout(t);
		timers.clear();
		emit({ receipts: new Map(), done: 0 });
	},
};

export function useReceipts(): State {
	return useSyncExternalStore(receiptStore.subscribe, receiptStore.get);
}
