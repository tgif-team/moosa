import { zValidator } from "@hono/zod-validator";
import { db, dms, moosaMessages, sql } from "@moosa/db";
import { createDmSchema, LOBBY_ROOM_ID } from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import { dotwire, goalRoomId, inboxRoomId, memberToken } from "../dotwire";
import { clearRoom } from "../lib/chat-clear";
import { noticeOnOpen } from "../lib/habits/renotice";
import { nudgeOnOpen } from "../lib/moosa/open";

export const chat = new Hono()
	.get("/token", async (c) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		const userId = session.user.id;
		await dotwire.setUserRole(userId, "member");
		await dotwire.addRoomMembers(LOBBY_ROOM_ID, [userId]);
		await dotwire.addRoomMembers(inboxRoomId(userId), [userId]);
		await dotwire.addRoomMembers(goalRoomId(userId), [userId]);
		nudgeOnOpen(userId);
		noticeOnOpen(userId);
		return c.json({ token: await memberToken(userId) });
	})
	.get("/rooms", async (c) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		const me = session.user.id;
		await dotwire.addRoomMembers(goalRoomId(me), [me]);
		const rows = await db.query.dms.findMany({
			where: (d, { eq, or }) => or(eq(d.userA, me), eq(d.userB, me)),
			orderBy: (d, { desc }) => desc(d.createdAt),
		});
		const peerIds = rows.map((r) => (r.userA === me ? r.userB : r.userA));
		const peers = peerIds.length
			? await db.query.user.findMany({
					columns: { id: true, name: true, image: true },
					where: (u, { inArray }) => inArray(u.id, peerIds),
				})
			: [];
		return c.json({
			lobby: LOBBY_ROOM_ID,
			inbox: inboxRoomId(me),
			goals: goalRoomId(me),
			dms: rows.map((r, i) => ({
				id: r.id,
				peer: peers.find((p) => p.id === peerIds[i]) ?? null,
			})),
		});
	})
	.post("/dms", zValidator("json", createDmSchema), async (c) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		const me = session.user.id;
		const { userId } = c.req.valid("json");
		if (userId === me) return c.json({ error: "Cannot DM yourself" }, 400);
		const peer = await db.query.user.findFirst({
			columns: { id: true },
			where: (u, { eq }) => eq(u.id, userId),
		});
		if (!peer) return c.json({ error: "User not found" }, 404);
		const [userA, userB] = [me, userId].sort();
		const [dm] = await db
			.insert(dms)
			.values({ userA, userB })
			.onConflictDoUpdate({ target: [dms.userA, dms.userB], set: { userA } })
			.returning();
		await dotwire.addRoomMembers(dm.id, [userA, userB]);
		return c.json({ id: dm.id }, 201);
	})
	.delete("/inbox", async (c) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		const me = session.user.id;
		const startedAt = new Date();
		let result: Awaited<ReturnType<typeof clearRoom>>;
		try {
			result = await clearRoom(dotwire, inboxRoomId(me), me);
		} catch (e) {
			console.warn(
				"[chat] clear failed",
				e instanceof Error ? e.name : "error",
			);
			return c.json({ error: "Chat service unavailable" }, 502);
		}
		await db
			.update(moosaMessages)
			.set({ body: "" })
			.where(
				sql`${moosaMessages.userId} = ${me} and ${moosaMessages.createdAt} <= ${startedAt.toISOString()}`,
			);
		return c.json({ cleared: result.cleared, failed: result.failed });
	})
	.delete("/goals", async (c) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		const me = session.user.id;
		let result: Awaited<ReturnType<typeof clearRoom>>;
		try {
			result = await clearRoom(dotwire, goalRoomId(me), me);
		} catch (e) {
			console.warn(
				"[chat] clear failed",
				e instanceof Error ? e.name : "error",
			);
			return c.json({ error: "Chat service unavailable" }, 502);
		}
		return c.json({ cleared: result.cleared, failed: result.failed });
	});
