// Sorting your spending (#317): what is still to sort in a period, the one
// direct save for a payment's answer (no Moosa-inbox round trip), "same for
// all payments to them", the trips and events to pick from, and the
// all-time history with one shop or person.
import { zValidator } from "@hono/zod-validator";
import { db, eq, paymentGroups } from "@moosa/db";
import {
	historyQuerySchema,
	idSchema,
	OUT_CATEGORIES,
	type PaymentGroup,
	sortAllSchema,
	sortSaveSchema,
	splitWordsSchema,
	toSortQuerySchema,
} from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import { keyOf, looksLikePerson } from "../lib/categorise/names";
import { categoriseStored } from "../lib/categorise/resolve";
import { historyFor } from "../lib/money/history";
import { groupsFor } from "../lib/money/payment-reads";
import { setPurpose } from "../lib/money/payments";
import { splitWords } from "../lib/money/split-words";
import { labelsOf, removeLabel, setLabel } from "../lib/money/store";
import { answerOf, TESTING, toSortFor } from "../lib/money/to-sort";
import { refreshLater } from "../lib/moosa/refresh";
import { periodError } from "../lib/period/load";
import { logosFor } from "../lib/period/logos";
import { todayIn } from "../lib/review/dates";
import { freezeSettledForKey } from "../lib/review/freeze";

const userId = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

async function purchase(userId: string, id: string) {
	const row = await db.query.transactions.findFirst({
		columns: { id: true, merchantName: true, merchantRaw: true },
		where: (t, { and, eq }) => and(eq(t.id, id), eq(t.userId, userId)),
	});
	return row ?? null;
}

export const sort = new Hono()
	.get("/", zValidator("query", toSortQuerySchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const { from, to } = c.req.valid("query");
		const error = periodError(from, to, todayIn(new Date()));
		if (error) return c.json({ error }, 400);
		const out = await toSortFor(me, from, to);
		return c.json({ ...out, logos: logosFor(out.items.map((i) => i.logo)) });
	})
	// Every trip and event, the empty ones too (a trip planned before its
	// first payment), newest first.
	.get("/groups", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const [used, all] = await Promise.all([
			groupsFor(me),
			db
				.select({ id: paymentGroups.id, name: paymentGroups.name })
				.from(paymentGroups)
				.where(eq(paymentGroups.userId, me)),
		]);
		const seen = new Set(used.map((g) => g.id));
		const empty: PaymentGroup[] = all
			.filter((g) => !seen.has(g.id))
			.map((g) => ({ ...g, count: 0, totals: [], from: null, to: null }));
		return c.json([...used, ...empty]);
	})
	.get("/history", zValidator("query", historyQuerySchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const out = await historyFor(
			me,
			c.req.valid("query").key,
			todayIn(new Date()),
		);
		return out ? c.json(out) : c.json({ error: "Not found" }, 404);
	})
	// Read the user's words about several payments; nothing is saved here.
	.post("/split", zValidator("json", splitWordsSchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const { ids, words } = c.req.valid("json");
		const out = await splitWords(me, ids, words);
		return out ? c.json(out) : c.json({ error: "Not found" }, 404);
	})
	.put("/:id", zValidator("json", sortSaveSchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const id = idSchema.safeParse(c.req.param("id")).data;
		if (!id) return c.json({ error: "Not found" }, 404);
		const body = c.req.valid("json");
		const set = await setPurpose(me, "out", id, {
			...answerOf(body.category, body.note),
			...(body.group !== undefined && { group: body.group }),
		});
		if (!set.ok)
			return set.reason === "not_found"
				? c.json({ error: "Not found" }, 404)
				: c.json({ error: "That answer doesn't fit." }, 400);
		await categoriseStored(me).catch(() => 0);
		refreshLater(me);
		const strip = (s: typeof set.before) =>
			s && { category: s.category, note: s.note, group: s.group };
		return c.json({ before: strip(set.before), after: strip(set.after) });
	})
	// "Same for all payments to them": the answer for the shop or person, which
	// never moves a payment the user sorted one by one.
	.post("/:id/all", zValidator("json", sortAllSchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const id = idSchema.safeParse(c.req.param("id")).data;
		const row = id ? await purchase(me, id) : null;
		if (!row) return c.json({ error: "Not found" }, 404);
		const raw = c.req.valid("json").category;
		const category = raw === TESTING ? "transfer" : raw;
		if (category !== null && !OUT_CATEGORIES.includes(category))
			return c.json({ error: "That answer doesn't fit." }, 400);
		const key = keyOf(row);
		await freezeSettledForKey(me, key);
		const known = (await labelsOf(me)).get(`out|${key}`);
		const before = known?.category ?? null;
		let moved = 0;
		if (category === null) {
			if (known) await removeLabel(me, key, "out");
			await categoriseStored(me).catch(() => 0);
		} else
			moved = await setLabel(me, key, {
				direction: "out",
				category,
				note: known?.note ?? null,
				goalId: known?.goalId ?? null,
				shop: !looksLikePerson(row.merchantName ?? row.merchantRaw),
			});
		refreshLater(me);
		return c.json({ before, moved });
	});
