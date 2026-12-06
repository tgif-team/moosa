import { type CreateGoal, createGoalSchema, type Pattern } from "@moosa/shared";

const WEEKDAY_PLURALS = {
	mon: "Mondays",
	tue: "Tuesdays",
	wed: "Wednesdays",
	thu: "Thursdays",
	fri: "Fridays",
	sat: "Saturdays",
	sun: "Sundays",
} as const;

const FOOD_OUT = new Set(["fast_food", "delivery", "restaurant"]);

/**
 * A Swap goal for the editor. Nothing is saved here. The `situation` is one the
 * score engine reads (`score/match.ts`), and the words say what it counts,
 * which is not always the whole pattern.
 */
export function swapDraft(
	p: Pick<Pattern, "situation" | "category">,
): CreateGoal {
	const { kind, label, weekday } = p.situation;
	const prefer = FOOD_OUT.has(p.category)
		? "groceries"
		: "something I planned ahead";
	const avoid = p.category.replace(/_/g, " ");
	const choose = `I'd like to choose ${prefer} over ${avoid}`;
	let situation = label;
	let originalWords = `On ${label}, ${choose}.`;
	if (kind === "long_weekday" && weekday) {
		// The engine's "long day" is longer than the detector's, so the goal
		// counts every such weekday.
		situation = WEEKDAY_PLURALS[weekday];
		originalWords = `On ${situation}, ${choose}.`;
	} else if (kind === "long_day") {
		originalWords = `On days with 7 or more booked hours, ${choose}.`;
	} else if (kind === "deadline") {
		// The engine counts the 48 hours before a deadline, not only its day.
		originalWords = `When a deadline is within two days, ${choose}.`;
	} else if (kind === "late_day") {
		// The engine has no "booked past 6 pm"; its long day is the closest.
		situation = "long days";
		originalWords = `On days with 7 or more booked hours, ${choose}.`;
	} else if (kind === "before_deadline") {
		originalWords = `When a deadline is within two days, ${choose}.`;
		situation = "deadline days";
	} else if (kind === "after_workout") {
		situation = "gym days";
		originalWords = `On gym days, ${choose}.`;
	} else if (kind === "time_of_day") {
		originalWords = `${label === "nights" ? "At night" : `In the ${label}`}, ${choose}.`;
	} else if (kind === "long_since_food") {
		// The engine has no "hours since food", so this one counts every day.
		situation = "any day";
		originalWords = `On any day, ${choose}.`;
	}
	return createGoalSchema.parse({
		type: "swap",
		originalWords,
		situation,
		avoid,
		prefer,
	});
}
