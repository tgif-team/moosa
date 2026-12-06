import { addDays, at, buildPersona, localDate } from "../v1/persona";

export const merchantKeyOf = (name: string) =>
	name
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]/g, "")
		.slice(0, 80);

const ft = (n: number) => `${String(n).replace(/\B(?=(\d{3})+$)/g, " ")} Ft`;

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/** #240: her savings pocket for the Japan trip, and its weekly transfers. */
export const JAPAN_POCKET = "Japan pocket";
const JAPAN_TRANSFERS = 7;

type Feel = "rough" | "low" | "okay" | "good" | "great";
type Kind = "planned" | "needed" | "rough_day" | "treat" | "impulse";

export function buildPersonaV2(now: Date = new Date()) {
	const today = localDate(now);
	const v1 = buildPersona(now);
	const day = (back: number) => addDays(today, -back);
	const dateOf = (t: { occurredAt: string }) =>
		localDate(new Date(t.occurredAt));
	const pick = (category: string, from: number, to: number, min = 0) =>
		v1.transactions
			.filter(
				(t) =>
					t.category === category &&
					dateOf(t) >= day(from) &&
					dateOf(t) <= day(to) &&
					Number(t.money.amount) >= min,
			)
			.at(-1);

	const backOf = (wd: number, nth: number) =>
		Array.from({ length: 38 }, (_, i) => i + 3).filter(
			(back) => weekday(day(back)) === wd,
		)[nth] as number;
	const paid = (
		id: string,
		name: string,
		raw: string,
		amount: number,
		back: number,
		time: string,
		category: string | null,
	) => ({
		id: `v2-${id}`,
		merchantName: name,
		merchantRaw: raw,
		amount: String(amount),
		category,
		occurredAt: at(day(back), time),
	});
	// #240: 10 000 Ft to her Japan pocket on Mondays for seven weeks, so the
	// saving goal shows real progress (70 000 of 300 000, on track).
	const japan = Array.from({ length: JAPAN_TRANSFERS }, (_, i) =>
		paid(
			`japan-${i + 1}`,
			JAPAN_POCKET,
			"To JAPAN pocket",
			10000,
			backOf(1, 0) + 7 * i,
			"07:30",
			"saved",
		),
	);
	const bankPurchases = [
		...japan,
		paid("rent-1", "Varga Máté", "Varga Máté", 45000, 39, "08:05", "rent"),
		paid("rent-2", "Varga Máté", "Varga Máté", 45000, 9, "08:05", "rent"),
		paid(
			"dora-1",
			"Horváth Dóra",
			"Horváth Dóra",
			3800,
			25,
			"18:40",
			"transfer",
		),
		paid(
			"dora-2",
			"Horváth Dóra",
			"Horváth Dóra",
			5200,
			17,
			"20:15",
			"transfer",
		),
		paid(
			"dora-3",
			"Horváth Dóra",
			"Horváth Dóra",
			4500,
			4,
			"19:10",
			"transfer",
		),
		paid("balaton", "Kiss Ádám", "Kiss Ádám", 18000, 20, "11:30", "transfer"),
		paid(
			"claude-1",
			"Claude",
			"CLAUDE.AI SUBSCRIPTION",
			8000,
			36,
			"06:10",
			"subscription",
		),
		paid(
			"claude-2",
			"Claude",
			"CLAUDE.AI SUBSCRIPTION",
			8000,
			6,
			"06:10",
			"subscription",
		),
		paid(
			"chatgpt-1",
			"ChatGPT",
			"OPENAI *CHATGPT SUBSCR",
			8500,
			42,
			"06:20",
			"subscription",
		),
		paid(
			"chatgpt-2",
			"ChatGPT",
			"OPENAI *CHATGPT SUBSCR",
			8500,
			12,
			"06:20",
			"subscription",
		),
		paid(
			"bistro-1",
			"Sarok Bisztró",
			"SAROK BISZTRO BP IX",
			2900,
			backOf(2, 2),
			"17:45",
			"transfer",
		),
		paid(
			"bistro-2",
			"Sarok Bisztró",
			"SAROK BISZTRO BP IX",
			3300,
			backOf(2, 0),
			"17:50",
			"transfer",
		),
	];

	const got = (
		id: string,
		name: string,
		amount: number,
		occurredAt: string,
		category: string | null,
	) => ({
		id: `v2-in-${id}`,
		payerName: name,
		payerKey: merchantKeyOf(name),
		amount: String(amount),
		category,
		occurredAt,
	});
	const employer = "Meló-Diák Iskolaszövetkezet";
	const moneyIn = [
		got("allowance-1", "Kovács Éva", 60000, at(day(68), "10:00"), "allowance"),
		got("allowance-2", "Kovács Éva", 60000, at(day(38), "10:00"), "allowance"),
		got("allowance-3", "Kovács Éva", 60000, at(day(8), "10:00"), "allowance"),
		got("pay-1", employer, 78500, at(day(62), "09:15"), "salary"),
		got("pay-2", employer, 84200, at(day(32), "09:15"), "salary"),
		got("pay-3", employer, 81000, at(day(2), "09:15"), "salary"),
		got("gergo", "Szabó Gergő", 6000, at(day(19), "16:20"), "paid_back"),
	];

	const half = (amount: string) => Math.round(Number(amount) / 20) * 10;
	const shared = v1.transactions
		.filter((t) => t.merchantName === "Netflix" && dateOf(t) <= day(2))
		.at(-1);
	const splits = shared
		? [
				{
					id: "v2-split-lilla",
					transactionId: shared.id,
					moneyInId: "v2-in-lilla",
					amount: String(half(shared.money.amount)),
				},
			]
		: [];
	if (shared)
		moneyIn.push(
			got(
				"lilla",
				"Tóth Lilla",
				half(shared.money.amount),
				at(addDays(dateOf(shared), 1), "18:05"),
				"paid_back",
			),
		);
	const dinner = pick("restaurant", 25, 3) ?? pick("bars", 25, 3);
	if (dinner)
		moneyIn.push(
			got(
				"bence",
				"Nagy Bence",
				half(dinner.money.amount),
				at(addDays(dateOf(dinner), 1), "09:40"),
				null,
			),
		);

	const labels = [
		{
			key: merchantKeyOf("Varga Máté"),
			direction: "out" as const,
			category: "rent",
			note: "Rent, my half",
		},
		{
			key: merchantKeyOf("Kovács Éva"),
			direction: "in" as const,
			category: "allowance",
			note: "Mom",
		},
	];

	const group = { id: "v2-group-balaton", name: "Balaton weekend" };
	const purposes: {
		id: string;
		transactionId?: string;
		moneyInId?: string;
		category: string | null;
		note: string | null;
		grouped: boolean;
	}[] = [
		{
			id: "v2-purpose-balaton",
			transactionId: "v2-balaton",
			category: null,
			note: "Balaton house, my share",
			grouped: true,
		},
		{
			id: "v2-purpose-gergo",
			moneyInId: "v2-in-gergo",
			category: "paid_back",
			note: "His part of the Balaton house",
			grouped: true,
		},
	];
	if (shared)
		purposes.push({
			id: "v2-purpose-lilla",
			moneyInId: "v2-in-lilla",
			category: "paid_back",
			note: null,
			grouped: false,
		});

	const origins: {
		id: string;
		transactionId?: string;
		moneyInId?: string;
		category: string | null;
	}[] = [
		...["v2-rent-1", "v2-rent-2"].map((transactionId) => ({
			id: `v2-origin-${transactionId}`,
			transactionId,
			category: "transfer",
		})),
		...moneyIn
			.filter((m) => m.category === "allowance" || m.category === "paid_back")
			.map((m) => ({
				id: `v2-origin-${m.id}`,
				moneyInId: m.id,
				category: null,
			})),
	];

	const settled = ["v2-rent-1", "v2-rent-2"].map((transactionId) => ({
		transactionId,
		category: "transfer",
	}));

	const answered = (category: string, kind: Kind, note: string | null) => {
		const t = pick(category, 40, 3);
		return t ? [{ transactionId: t.id, kind, note }] : [];
	};
	const contexts = [
		...answered("entertainment", "treat", "Film night, planned all week"),
		...answered("canteen", "needed", null),
	];

	const deadlines = new Set(
		v1.calendarEvents
			.filter((e) => e.kind === "deadline")
			.map((e) => localDate(new Date(e.startsAt))),
	);
	const feelOf = (date: string): { feel: Feel; tags: string[] } => {
		const wd = weekday(date);
		if (deadlines.has(date))
			return { feel: "rough", tags: ["stressed", "rushed"] };
		if (wd === 2) return { feel: "low", tags: ["tired", "busy"] };
		if (wd === 6) return { feel: "great", tags: ["social"] };
		if (wd === 0) return { feel: "good", tags: ["calm"] };
		if (wd === 4) return { feel: "okay", tags: ["busy"] };
		return { feel: "good", tags: ["focused"] };
	};
	let noted = false;
	const checkins = Array.from({ length: 14 }, (_, i) => i + 2)
		.filter((back) => back !== 6 && back !== 11)
		.map((back) => {
			const date = day(back);
			const longDay = weekday(date) === 2 && !noted;
			if (longDay) noted = true;
			return {
				date,
				...feelOf(date),
				note: longDay
					? "Classes from 8 to 5, nothing to eat since morning."
					: null,
			};
		});

	const ask = (direction: "in" | "out", name: string, count: number) =>
		`ask:${direction}|${merchantKeyOf(name)}|${count}`;
	const questions: { id: string; text: string; offer: unknown }[] = [
		{
			id: `group:ai-tools|${today.slice(0, 7)}`,
			text: `You're paying for AI tools every month (Claude, ChatGPT, ${ft(16500)}). Using them for your studies or building something? Want a monthly limit?`,
			offer: {
				type: "limit",
				originalWords: "keep AI tools under 17 000 Ft a month",
				subject: "AI tools",
				cap: { amount: "17000", currency: "HUF" },
				period: "month",
			},
		},
		{
			id: ask("out", "Horváth Dóra", 3),
			text: `Three payments to the same person, ${ft(13500)} in all. Shared groceries, paying them back, or something else?`,
			offer: null,
		},
		{
			id: ask("out", "Kiss Ádám", 1),
			text: `${ft(18000)} to one person in one go. A trip together, rent, or paying them back?`,
			offer: null,
		},
		{
			id: ask("out", "Sarok Bisztró", 2),
			text: `Two dinners at Sarok Bisztró after class, ${ft(6200)}. A quick bite on a long day, or eating out with someone?`,
			offer: null,
		},
	];
	if (dinner)
		questions.push({
			id: ask("in", "Nagy Bence", 1),
			text: `${ft(half(dinner.money.amount))} came in the day after ${dinner.category === "bars" ? "a night out" : "you ate out"}. Their half of the bill, or something else?`,
			offer: null,
		});

	const merchantAnswers = [
		{
			key: merchantKeyOf("Claude"),
			category: "subscription",
			confidence: 0.9,
			name: "Claude",
			kind: "AI tools",
		},
		{
			key: merchantKeyOf("ChatGPT"),
			category: "subscription",
			confidence: 0.9,
			name: "ChatGPT",
			kind: "AI tools",
		},
		{
			key: merchantKeyOf("Sarok Bisztró"),
			category: null,
			confidence: 0.3,
			name: "Sarok Bisztró",
			kind: null,
		},
	];

	return {
		bankPurchases,
		moneyIn,
		labels,
		group,
		purposes,
		origins,
		splits,
		settled,
		contexts,
		checkins,
		budget: { amount: "90000", currency: "HUF" },
		questions,
		merchantAnswers,
	};
}
