import { pruneConversations, usersWithConversations } from "./store";

// #263: retention runs on the server every hour for every user, not only
// when someone opens Moosa, so an old conversation goes even if the app
// is never opened again.

const EVERY_MS = 60 * 60_000;

export async function sweepConversations(
	now: Date = new Date(),
	deps: {
		users: () => Promise<string[]>;
		prune: (userId: string, now: Date) => Promise<string[]>;
	} = { users: usersWithConversations, prune: pruneConversations },
): Promise<number> {
	let removed = 0;
	for (const userId of await deps.users()) {
		try {
			removed += (await deps.prune(userId, now)).length;
		} catch {
			console.warn("[conversations] prune postponed");
		}
	}
	return removed;
}

export function startConversationSchedule() {
	const tick = () =>
		sweepConversations()
			.then((n) => {
				if (n) console.info(`[conversations] removed ${n} old conversations`);
			})
			.catch(() => console.warn("[conversations] sweep skipped"));
	void tick();
	setInterval(tick, EVERY_MS).unref();
}
