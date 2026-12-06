import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { TeachAsk } from "@moosa/shared";
import type { StructuredClient } from "../src/lib/llm-seam";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const {
	and,
	db,
	eq,
	inArray,
	merchantAnswers,
	moneyQuestions,
	sql,
	transactions,
	user,
} = await import("@moosa/db");
const { answerMoneyQuestion, moneyQuestionsFor, writeAskQuestions } =
	await import("../src/lib/categorise/questions");
const { keyOf } = await import("../src/lib/categorise/names");
const { teachAsk } = await import("../src/lib/money/teach");
const { addGoal } = await import("../src/lib/goals");
const { getUserGoals } = await import("../src/lib/pause/goals");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-questions-${randomUUID()}`;

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Questions test", email: `${ME}@example.test` });
});

const TAG = randomUUID().slice(0, 8);
const LETTERS = TAG.replace(/\d/g, (d) => "ghijklmnop"[Number(d)] ?? "g");
const CLAUDE = `Claude (Anthropic) ${TAG}`;
const CHATGPT = `ChatGPT ${TAG}`;
const BURGER = `Burger Place ${TAG} KFT`;
const PERSON = `Kovács ${LETTERS.charAt(0).toUpperCase()}${LETTERS.slice(1)}`;
const NOW = new Date("2026-12-06T12:00:00.000Z");
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW.getTime() + days * DAY);
const GROUP_ID = "group:ai-tools|2026-12";
const KEYS = [CLAUDE, CHATGPT, BURGER, PERSON].map((n) =>
	keyOf({ merchantName: n, merchantRaw: n }),
);

before(async () => {
	if (!online) return;
	const row = (
		name: string,
		amount: string,
		days: number,
		category: string | null,
	) => ({
		userId: ME,
		amount,
		currency: "HUF",
		merchantRaw: name,
		merchantName: name,
		category,
		occurredAt: at(days),
		source: "bank" as const,
	});
	await db
		.insert(transactions)
		.values([
			row(CLAUDE, "7000", -3, "subscription"),
			row(CLAUDE, "7000", -20, "subscription"),
			row(CHATGPT, "7000", -5, "subscription"),
			row(BURGER, "2000", -2, "eating_out"),
			row(PERSON, "140000", -4, null),
		]);
	const kinds = [
		[CLAUDE, "AI tools"],
		[CHATGPT, "AI tools"],
		[BURGER, "Fast food"],
		[PERSON, "AI tools"],
	] as const;
	await db
		.insert(merchantAnswers)
		.values(
			kinds.map(([name, kind], i) => ({
				key: KEYS[i] as string,
				category: null,
				confidence: 0,
				name: name === PERSON ? null : name,
				kind,
				person: name === PERSON,
			})),
		)
		.onConflictDoNothing();
});

after(async () => {
	if (online) {
		await db.delete(user).where(eq(user.id, ME));
		await db.delete(merchantAnswers).where(inArray(merchantAnswers.key, KEYS));
	}
	await (db.$client as { end: () => Promise<void> }).end();
});

const ask = (over: Partial<TeachAsk>): TeachAsk => ({
	key: "k",
	direction: "out",
	name: "X",
	count: 1,
	total: { amount: "140000.00", currency: "HUF" },
	lastAt: "2026-12-04T10:00:00.000Z",
	guess: null,
	subject: "shop",
	options: [],
	more: [],
	saved: null,
	hint: null,
	question: null,
	...over,
});

const person = ask({
	key: "kovacs anna",
	name: "Kovács Anna",
	subject: "person",
	count: 2,
	guess: { id: "rent", reason: "Same amount every month" },
});
const shop = ask({
	key: "oddshop",
	name: "ODDSHOP",
	total: { amount: "4500.00", currency: "HUF" },
});

type Item = { id: string; question: string };

const fake = (answer: (ids: string[]) => Item[]) => {
	const inputs: Record<string, unknown>[] = [];
	const client = (async (opts: { input: Record<string, unknown> }) => {
		inputs.push(opts.input);
		const ids = (opts.input.items as { id: string }[]).map((i) => i.id);
		return { items: answer(ids) };
	}) as unknown as StructuredClient;
	return { inputs, client };
};

const on = { isLive: () => true, aiOn: async () => true };

test("writes one question per ask without the person's name, then reuses it", {
	skip,
}, async () => {
	const { inputs, client } = fake((ids) =>
		ids.map((id) => ({
			id,
			question:
				id === "0"
					? "You sent this person 140 000 Ft twice. Rent, your half of something, or a loan?"
					: "What kind of shop is ODDSHOP: groceries, a gift, or something else?",
		})),
	);
	const out = await writeAskQuestions(ME, [person, shop], { ...on, client });
	assert.equal(inputs.length, 1);
	const sent = JSON.stringify(inputs[0]);
	assert.equal(sent.includes("Kovács"), false);
	assert.equal(sent.includes("Anna"), false);
	const items = inputs[0]?.items as Record<string, unknown>[];
	assert.equal(sent.includes("kovacs"), false);
	assert.deepEqual(items[0], {
		id: "0",
		subject: "a person",
		direction: "paid",
		count: 2,
		total: "140 000 Ft",
		last: "2026-12-04",
		guess: "Rent or bills",
	});
	assert.equal(items[1]?.subject, "a shop called ODDSHOP");
	assert.equal(items[1]?.guess, null);
	assert.match(out.get("out|kovacs anna") ?? "", /Rent, your half/);
	assert.match(out.get("out|oddshop") ?? "", /ODDSHOP/);
	const rows = await db.query.moneyQuestions.findMany({
		where: (q, { eq }) => eq(q.userId, ME),
	});
	assert.deepEqual(rows.map((r) => [r.id, r.status]).sort(), [
		["ask:out|kovacs anna|2", "open"],
		["ask:out|oddshop|1", "open"],
	]);

	const again = fake(() => []);
	const cached = await writeAskQuestions(ME, [person, shop], {
		...on,
		client: again.client,
	});
	assert.equal(again.inputs.length, 0);
	assert.equal(cached.size, 2);
	assert.equal(cached.get("out|oddshop"), out.get("out|oddshop"));
});

test("a payee the model called a person is asked about as a person, never by name", {
	skip,
}, async () => {
	const name = `Marci${LETTERS}`;
	const key = keyOf({ merchantName: name, merchantRaw: name });
	await db
		.insert(merchantAnswers)
		.values({ key, category: null, confidence: 0, person: true })
		.onConflictDoNothing();
	try {
		const taught = await teachAsk(
			ME,
			{
				key,
				direction: "out",
				name,
				count: 1,
				total: { amount: "8000.00", currency: "HUF" },
				lastAt: "2026-12-04T10:00:00.000Z",
				guess: null,
			},
			{ payments: [], goals: [], usual: [], saved: null },
			{ aiOn: async () => false },
		);
		assert.equal(taught.subject, "person");
		const { inputs, client } = fake((ids) =>
			ids.map((id) => ({ id, question: "Your half of something, or a loan?" })),
		);
		await writeAskQuestions(ME, [taught], { ...on, client });
		const items = inputs[0]?.items as Record<string, unknown>[];
		assert.equal(items[0]?.subject, "a person");
		assert.equal(JSON.stringify(inputs).includes(LETTERS), false);
	} finally {
		await db.delete(merchantAnswers).where(eq(merchantAnswers.key, key));
		await db
			.delete(moneyQuestions)
			.where(
				and(
					eq(moneyQuestions.userId, ME),
					eq(moneyQuestions.id, `ask:out|${key}|1`),
				),
			);
	}
});

test("AI off sends nothing and returns no questions", { skip }, async () => {
	const { inputs, client } = fake(() => []);
	const out = await writeAskQuestions(ME, [ask({ key: "off" })], {
		client,
		isLive: () => true,
		aiOn: async () => false,
	});
	assert.equal(out.size, 0);
	assert.equal(inputs.length, 0);
});

test("long, empty or number-filled questions are dropped", {
	skip,
}, async () => {
	const { client } = fake(() => [
		{ id: "0", question: "x".repeat(200) },
		{ id: "1", question: "  " },
		{ id: "2", question: "Was 140000 Ft rent or a loan?" },
		{ id: "3", question: "Was this a refund or someone paying you back?" },
	]);
	const out = await writeAskQuestions(
		ME,
		[
			ask({ key: "long" }),
			ask({ key: "empty" }),
			ask({ key: "digits" }),
			ask({ key: "ok", direction: "in" }),
		],
		{ ...on, client },
	);
	assert.deepEqual([...out.keys()], ["in|ok"]);
	const stored = await db
		.select()
		.from(moneyQuestions)
		.where(eq(moneyQuestions.userId, ME));
	assert.equal(
		stored.some((r) => r.id.startsWith("ask:out|long")),
		false,
	);
});

type Offer = Record<string, unknown>;
const limitOffer: Offer = {
	type: "limit",
	subject: "AI tools",
	capAmount: 15000,
	period: "month",
	words: "Keep AI tools under 15 000 Ft a month",
};

const groupFake = (offer: Offer) => {
	const inputs: Record<string, unknown>[] = [];
	const client = (async (opts: { input: Record<string, unknown> }) => {
		inputs.push(opts.input);
		const ids = (opts.input.groups as { id: string }[]).map((g) => g.id);
		return {
			groups: ids.map((id) => ({
				id,
				question:
					"You're paying for AI tools every month. Using them for yourself or building something? Want a monthly limit?",
				offer,
			})),
		};
	}) as unknown as StructuredClient;
	return { inputs, client };
};

const forgetGroups = () =>
	db
		.delete(moneyQuestions)
		.where(
			and(
				eq(moneyQuestions.userId, ME),
				sql`${moneyQuestions.id} like 'group:%'`,
			),
		);

const statusOf = async (id: string) =>
	(
		await db.query.moneyQuestions.findFirst({
			where: (q, { and, eq }) => and(eq(q.userId, ME), eq(q.id, id)),
		})
	)?.status;

test("an invalid offer leaves the question with no offer", {
	skip,
}, async () => {
	const { client } = groupFake({ ...limitOffer, capAmount: -5 });
	const out = await moneyQuestionsFor(ME, NOW, { ...on, client });
	assert.equal(out.length, 1);
	assert.equal(out[0]?.offer, null);
	assert.equal(out[0]?.offerLabel, null);
	await forgetGroups();
});

test("groups purchases by meaning without people, then reuses the text", {
	skip,
}, async () => {
	const { inputs, client } = groupFake(limitOffer);
	const out = await moneyQuestionsFor(ME, NOW, { ...on, client });
	assert.equal(inputs.length, 1);
	const sent = JSON.stringify(inputs[0]);
	assert.equal(sent.includes("Kovács"), false);
	assert.equal(sent.includes(LETTERS.slice(1)), false);
	const groups = inputs[0]?.groups as Record<string, unknown>[];
	assert.equal(groups.length, 1);
	assert.equal(groups[0]?.monthly, true);
	assert.equal(groups[0]?.total, "21 000 Ft");
	assert.equal(out.length, 1);
	const q = out[0];
	assert.equal(q?.id, GROUP_ID);
	assert.equal(q?.title, "AI tools");
	assert.equal(q?.count, 3);
	assert.deepEqual(q?.total, { amount: "21000", currency: "HUF" });
	assert.ok(q?.names.includes(CLAUDE));
	assert.ok(q?.names.includes(CHATGPT));
	assert.equal(q?.offer?.type, "limit");
	assert.match(q?.offerLabel ?? "", /^Keep AI tools under 15 000 Ft a month$/);

	const again = groupFake(limitOffer);
	const cached = await moneyQuestionsFor(ME, NOW, {
		...on,
		client: again.client,
	});
	assert.equal(again.inputs.length, 0);
	assert.deepEqual(cached, out);
});

test("AI off sends nothing and returns only stored questions", {
	skip,
}, async () => {
	const { inputs, client } = groupFake(limitOffer);
	const off = { client, isLive: () => true, aiOn: async () => false };
	assert.equal((await moneyQuestionsFor(ME, NOW, off)).length, 1);
	await forgetGroups();
	assert.deepEqual(await moneyQuestionsFor(ME, NOW, off), []);
	assert.equal(inputs.length, 0);
});

test("later hides the group for a week", { skip }, async () => {
	const { client } = groupFake(limitOffer);
	await moneyQuestionsFor(ME, NOW, { ...on, client });
	assert.deepEqual(await answerMoneyQuestion(ME, GROUP_ID, "later", NOW), {
		ok: true,
	});
	assert.deepEqual(await moneyQuestionsFor(ME, at(6), { ...on, client }), []);
	const back = await moneyQuestionsFor(ME, at(8), { ...on, client });
	assert.deepEqual(
		back.map((q) => q.id),
		[GROUP_ID],
	);
});

test("unknown, empty and full answers are refused", { skip }, async () => {
	const unknown = await answerMoneyQuestion(
		ME,
		"group:nope|2026-12",
		"fine",
		NOW,
	);
	assert.equal(!unknown.ok && unknown.status, 404);
	await db
		.update(moneyQuestions)
		.set({ offer: null })
		.where(and(eq(moneyQuestions.userId, ME), eq(moneyQuestions.id, GROUP_ID)));
	assert.deepEqual(await answerMoneyQuestion(ME, GROUP_ID, "accept", NOW), {
		ok: false,
		status: 400,
		error: "Nothing to set up.",
	});
	await forgetGroups();
	const { client } = groupFake(limitOffer);
	await moneyQuestionsFor(ME, NOW, { ...on, client });
	const goal = {
		type: "swap" as const,
		originalWords: "Tea instead of energy drinks",
		situation: "afternoon",
		avoid: "energy drinks",
		prefer: "tea",
	};
	for (let i = 0; i < 3; i++) await addGoal(ME, goal);
	assert.deepEqual(await answerMoneyQuestion(ME, GROUP_ID, "accept", NOW), {
		ok: false,
		status: 409,
		error: "You already have 3 goals.",
	});
	assert.equal(await statusOf(GROUP_ID), "open");
	await db.execute(sql`delete from goals where user_id = ${ME}`);
});

test("accept sets up the goal and the group stops asking this month", {
	skip,
}, async () => {
	const { client } = groupFake(limitOffer);
	assert.deepEqual(await answerMoneyQuestion(ME, GROUP_ID, "accept", NOW), {
		ok: true,
	});
	const goals = await getUserGoals(ME);
	assert.equal(goals.length, 1);
	assert.equal(goals[0]?.type, "limit");
	assert.equal(await statusOf(GROUP_ID), "accepted");
	assert.deepEqual(await moneyQuestionsFor(ME, at(1), { ...on, client }), []);
	assert.deepEqual(await answerMoneyQuestion(ME, GROUP_ID, "accept", NOW), {
		ok: true,
	});
	assert.equal((await getUserGoals(ME)).length, 1);
});

test("fine stops asking about the meaning in later months too", {
	skip,
}, async () => {
	await db.insert(transactions).values({
		userId: ME,
		amount: "15000",
		currency: "HUF",
		merchantRaw: CLAUDE,
		merchantName: CLAUDE,
		category: "subscription",
		occurredAt: at(33),
		source: "bank",
	});
	const { client } = groupFake(limitOffer);
	const next = await moneyQuestionsFor(ME, at(35), { ...on, client });
	assert.deepEqual(
		next.map((q) => q.id),
		["group:ai-tools|2027-01"],
	);
	assert.deepEqual(await answerMoneyQuestion(ME, GROUP_ID, "fine", NOW), {
		ok: true,
	});
	assert.deepEqual(await moneyQuestionsFor(ME, at(35), { ...on, client }), []);
});
