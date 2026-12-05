import { ApiError, createPurchaseCheck, sendReflection } from "./api/client";
import type { Decision, PurchaseCheckRequest } from "./api/types";
import type { PauseOutcome } from "./messages";
import { getSession } from "./session";
import { getSettings } from "./settings";

export type OutboxItem = {
	id: string;
	apiBaseUrl: string;
	email: string;
	check?: PurchaseCheckRequest;
	checkId?: string;
	reason: string;
	decision: Decision;
	createdAt: number;
};

export const OUTBOX_MAX_ITEMS = 50;
export const OUTBOX_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const FLUSH_ALARM = "moospause-outbox";

const KEY = "outbox";

async function load(): Promise<OutboxItem[]> {
	const stored = await chrome.storage.local.get(KEY);
	return (stored[KEY] as OutboxItem[] | undefined) ?? [];
}

let queue: Promise<unknown> = Promise.resolve();

function update(fn: (items: OutboxItem[]) => OutboxItem[]): Promise<void> {
	const run = queue.then(async () => {
		await chrome.storage.local.set({ [KEY]: fn(await load()) });
	});
	queue = run.catch(() => {});
	return run;
}

const enqueue = (item: OutboxItem) =>
	update((items) => [...items, item].slice(-OUTBOX_MAX_ITEMS));

const isRetryable = (e: unknown) => !(e instanceof ApiError) || e.status >= 500;

export async function recordOutcome(outcome: PauseOutcome): Promise<void> {
	const settings = await getSettings();
	const session = await getSession();
	if (settings.mockMode || session?.apiBaseUrl !== settings.apiBaseUrl) return;
	const { checkId, check, reason, decision } = outcome;
	if (checkId) {
		try {
			await sendReflection(settings, { checkId, reason, decision });
			return;
		} catch (e) {
			if (!isRetryable(e)) return;
		}
	}
	await enqueue({
		id: crypto.randomUUID(),
		apiBaseUrl: settings.apiBaseUrl,
		email: session.email,
		check: checkId ? undefined : check,
		checkId,
		reason,
		decision,
		createdAt: Date.now(),
	});
}

let flushing: Promise<void> | null = null;

export function flushOutbox(): Promise<void> {
	flushing ??= doFlush().finally(() => {
		flushing = null;
	});
	return flushing;
}

async function doFlush(): Promise<void> {
	const cutoff = Date.now() - OUTBOX_MAX_AGE_MS;
	await update((items) => items.filter((i) => i.createdAt >= cutoff));
	const settings = await getSettings();
	const session = await getSession();
	if (
		!session ||
		settings.mockMode ||
		session.apiBaseUrl !== settings.apiBaseUrl
	)
		return;
	const { apiBaseUrl: url, email } = session;
	const mine = (await load())
		.filter((i) => i.apiBaseUrl === url && i.email === email)
		.sort((a, b) => a.createdAt - b.createdAt);
	const remove = (id: string) =>
		update((items) => items.filter((i) => i.id !== id));
	for (const item of mine) {
		try {
			let checkId = item.checkId;
			if (!checkId) {
				if (!item.check) {
					await remove(item.id);
					continue;
				}
				checkId = (await createPurchaseCheck(settings, item.check)).checkId;
				const id = checkId;
				await update((items) =>
					items.map((i) => (i.id === item.id ? { ...i, checkId: id } : i)),
				);
			}
			await sendReflection(settings, {
				checkId,
				reason: item.reason,
				decision: item.decision,
			});
			await remove(item.id);
		} catch (e) {
			if (e instanceof ApiError && e.status === 401) {
				await update((items) =>
					items.filter((i) => !(i.apiBaseUrl === url && i.email === email)),
				);
				return;
			}
			if (isRetryable(e)) return;
			await remove(item.id);
		}
	}
}
