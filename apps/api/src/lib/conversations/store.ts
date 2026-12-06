import { and, db, eq, inArray, moosaConversations } from "@moosa/db";
import { MOOSA_SENDER_ID } from "@moosa/shared";
import { type ClearClient, clearRoom } from "../chat-clear";
import { expiredIds, type Kept } from "./retention";

// Moosa conversations (#263): one dotwire room per conversation, its id the
// row's id. dotwire is loaded on use, so importing this needs no settings.

export type ConversationRow = typeof moosaConversations.$inferSelect;

export type ConversationItem = {
	id: string;
	title: string | null;
	preview: string | null;
	screen: string | null;
	label: string | null;
	lastAt: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RoomClient = ClearClient & {
	addRoomMembers: (roomId: string, userIds: string[]) => Promise<unknown>;
	removeRoomMember: (roomId: string, userId: string) => Promise<unknown>;
};

const chat = async (): Promise<RoomClient> =>
	(await import("../../dotwire")).dotwire;

/** The conversations with at least one question, newest first. */
export async function listConversations(
	userId: string,
): Promise<ConversationItem[]> {
	const rows = await db.query.moosaConversations.findMany({
		where: (c, { and, eq, isNotNull }) =>
			and(eq(c.userId, userId), isNotNull(c.lastAt)),
		orderBy: (c, { desc }) => desc(c.lastAt),
	});
	return rows.map((r) => ({
		id: r.id,
		title: r.title,
		preview: r.preview,
		screen: r.screen,
		label: r.label,
		lastAt: (r.lastAt as Date).toISOString(),
	}));
}

/**
 * A new conversation to write in. An empty one the user opened earlier is
 * reused, so tapping New twice doesn't leave blank rooms behind.
 */
export async function startConversation(
	userId: string,
	client?: RoomClient,
): Promise<string> {
	const empty = await db.query.moosaConversations.findFirst({
		where: (c, { and, eq, isNull }) =>
			and(eq(c.userId, userId), isNull(c.lastAt)),
		orderBy: (c, { desc }) => desc(c.createdAt),
	});
	const id =
		empty?.id ??
		(
			await db
				.insert(moosaConversations)
				.values({ userId })
				.returning({ id: moosaConversations.id })
		)[0]?.id;
	if (!id) throw new Error("conversation not created");
	if (empty)
		await db
			.update(moosaConversations)
			.set({ createdAt: new Date() })
			.where(eq(moosaConversations.id, id));
	await (client ?? (await chat())).addRoomMembers(id, [
		userId,
		MOOSA_SENDER_ID,
	]);
	return id;
}

/** Whose conversation this room is; null for any other room. */
export async function conversationOf(
	roomId: string,
): Promise<ConversationRow | null> {
	if (!UUID.test(roomId)) return null;
	return (
		(await db.query.moosaConversations.findFirst({
			where: (c, { eq }) => eq(c.id, roomId),
		})) ?? null
	);
}

/**
 * Removes the conversations' messages from dotwire (as Clear does), takes the
 * user out of the rooms and deletes the rows. A room that can't be cleared is
 * still dropped from the list; the count says how many messages stayed.
 */
export async function deleteConversations(
	userId: string,
	ids: string[],
	client?: RoomClient,
): Promise<{ deleted: number; kept: number }> {
	if (ids.length === 0) return { deleted: 0, kept: 0 };
	const c = client ?? (await chat());
	const own = await db.query.moosaConversations.findMany({
		columns: { id: true },
		where: (r, { and, eq, inArray }) =>
			and(eq(r.userId, userId), inArray(r.id, ids)),
	});
	let kept = 0;
	for (const { id } of own) {
		try {
			await c.addRoomMembers(id, [userId]);
			kept += (await clearRoom(c, id, userId)).failed;
			await c.removeRoomMember(id, userId).catch(() => {});
		} catch (e) {
			console.warn(
				"[conversations] clear failed",
				e instanceof Error ? e.name : "error",
			);
			kept++;
		}
	}
	const gone = own.map((r) => r.id);
	if (gone.length)
		await db
			.delete(moosaConversations)
			.where(
				and(
					eq(moosaConversations.userId, userId),
					inArray(moosaConversations.id, gone),
				),
			);
	return { deleted: gone.length, kept };
}

export type PruneDeps = {
	rows: (userId: string) => Promise<Kept[]>;
	remove: (userId: string, ids: string[]) => Promise<unknown>;
};

const pruneDefaults: PruneDeps = {
	rows: (userId) =>
		db.query.moosaConversations.findMany({
			columns: { id: true, createdAt: true, lastAt: true },
			where: (c, { eq }) => eq(c.userId, userId),
		}),
	remove: (userId, ids) => deleteConversations(userId, ids),
};

/** Applies the retention rule to one user's conversations. */
export async function pruneConversations(
	userId: string,
	now: Date = new Date(),
	deps: Partial<PruneDeps> = {},
): Promise<string[]> {
	const d = { ...pruneDefaults, ...deps };
	const ids = expiredIds(await d.rows(userId), now);
	if (ids.length) await d.remove(userId, ids);
	return ids;
}

/** Every user with a conversation, for the hourly sweep. */
export async function usersWithConversations(): Promise<string[]> {
	const rows = await db
		.selectDistinct({ userId: moosaConversations.userId })
		.from(moosaConversations);
	return rows.map((r) => r.userId);
}

/** All conversation room ids of a user (account deletion clears them). */
export async function conversationRooms(userId: string): Promise<string[]> {
	const rows = await db.query.moosaConversations.findMany({
		columns: { id: true },
		where: (c, { eq }) => eq(c.userId, userId),
	});
	return rows.map((r) => r.id);
}

export async function noteQuestion(
	id: string,
	at: Date,
	viewing: { screen: string; label: string } | null,
	questions: number,
): Promise<void> {
	await db
		.update(moosaConversations)
		.set({
			lastAt: at,
			questions,
			...(viewing ? { screen: viewing.screen, label: viewing.label } : {}),
		})
		.where(eq(moosaConversations.id, id));
}

export async function noteAnswer(
	id: string,
	at: Date,
	preview: string | null,
): Promise<void> {
	await db
		.update(moosaConversations)
		.set({ lastAt: at, ...(preview ? { preview } : {}) })
		.where(eq(moosaConversations.id, id));
}

export async function setTitle(
	id: string,
	title: string,
	retitled: boolean,
): Promise<void> {
	await db
		.update(moosaConversations)
		.set({ title, ...(retitled ? { retitled: 1 } : {}) })
		.where(eq(moosaConversations.id, id));
}
