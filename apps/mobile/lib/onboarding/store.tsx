import type {
	BankConnection,
	HabitSummary,
	LearningStage,
	LeftOver,
	NoticedHabit,
	OnboardingDraft,
	OnboardingStep,
	OnboardingUpdate,
	TypicalSpending,
} from "@moosa/shared";
import { type Href, useRouter } from "expo-router";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";
import { onboardingApi } from "./api";
import { activeConnection } from "./bank";
import type { CalendarSource } from "./calendar";
import { nextStep, prevStep, progress, stepOf } from "./flow";
import { type PendingGoal, shouldClearPending } from "./pending";
import { clearPendingGoal, readPendingGoal } from "./pending-store";

// One small store for the whole flow, so Back never loses an answer. Answers
// are saved as the user goes; the store only keeps them in memory between
// screens. Resume data comes from the server on open.

export type Answers = {
	draft: OnboardingDraft;
	typicalSpending: TypicalSpending | null;
	leftOver: LeftOver | null;
	activities: { chips: string[]; note: string };
	/** History imported now or earlier: the "found" summary. */
	imported: HabitSummary | null;
	importStage: LearningStage | null;
	calendars: CalendarSource[];
	/** The bank connected in onboarding, if any. */
	bank: BankConnection | null;
	/** Connected, but its purchases are still coming in. */
	bankPending: boolean;
	/** Habits Moosa noticed, with the user's answers. */
	habits: NoticedHabit[];
};

const EMPTY: Answers = {
	draft: { goalChips: [], goalText: "", goalCards: [] },
	typicalSpending: null,
	leftOver: null,
	activities: { chips: [], note: "" },
	imported: null,
	importStage: null,
	calendars: [],
	bank: null,
	bankPending: false,
	habits: [],
};

type Load =
	| { status: "loading" }
	| { status: "error" }
	| { status: "ready"; resumeAt: OnboardingStep | null };

type Store = {
	load: Load;
	retryLoad: () => void;
	answers: Answers;
	setAnswers: (patch: Partial<Answers>) => void;
	/** False while the server has no /api/onboarding yet (before merge). */
	serverHasOnboarding: boolean;
	/** Saves to /api/onboarding; a missing route counts as saved. */
	persist: (update: OnboardingUpdate) => Promise<boolean>;
	/** Goal words given before sign-up, still waiting for their cards. */
	pendingGoal: PendingGoal | null;
	/** Forgets the pending words, here and on the device. */
	clearPending: () => void;
};

const Ctx = createContext<Store | null>(null);

export function OnboardingProvider({ children }: { children: ReactNode }) {
	const [load, setLoad] = useState<Load>({ status: "loading" });
	const [attempt, setAttempt] = useState(0);
	const [answers, setAnswersState] = useState<Answers>(EMPTY);
	const [serverHasOnboarding, setServerHas] = useState(true);
	const [pendingGoal, setPendingGoal] = useState<PendingGoal | null>(null);

	useEffect(() => {
		let live = true;
		void attempt;
		(async () => {
			const [state, activities, summary, calendars, banks, pending] =
				await Promise.all([
					onboardingApi.state(),
					onboardingApi.activities(),
					onboardingApi.importSummary(),
					onboardingApi.calendarSources(),
					onboardingApi.bankConnections(),
					readPendingGoal(),
				]);
			if (!live) return;
			// 404: the server doesn't have onboarding yet (#12 not merged there).
			if (!state.ok && state.status !== 404) {
				setLoad({ status: "error" });
				return;
			}
			setServerHas(state.ok);
			const s = state.ok ? state.data : null;
			const imported =
				summary.ok && summary.data.purchases > 0 ? summary.data : null;
			const bank = banks.ok ? activeConnection(banks.data.connections) : null;
			setAnswersState({
				draft: s?.draft ?? EMPTY.draft,
				typicalSpending: s?.typicalSpending ?? null,
				leftOver: s?.leftOver ?? null,
				activities: activities.ok
					? { chips: activities.data.chips, note: activities.data.note }
					: EMPTY.activities,
				imported,
				importStage: imported?.learning.stage ?? null,
				calendars: calendars.ok ? calendars.data.sources : [],
				bank,
				bankPending: Boolean(bank?.syncing),
				habits: [],
			});
			// Cards already drafted on the server: the pending words are used up.
			const hasServerCards = (s?.draft?.goalCards.length ?? 0) > 0;
			if (pending && shouldClearPending({ hasGoals: false, hasServerCards })) {
				void clearPendingGoal();
				setPendingGoal(null);
			} else {
				setPendingGoal(pending);
			}
			setLoad({ status: "ready", resumeAt: s?.step ?? null });
		})();
		return () => {
			live = false;
		};
	}, [attempt]);

	const setAnswers = useCallback(
		(patch: Partial<Answers>) => setAnswersState((a) => ({ ...a, ...patch })),
		[],
	);

	const persist = useCallback(
		async (update: OnboardingUpdate) => {
			if (!serverHasOnboarding) return true;
			const res = await onboardingApi.save(update);
			if (res.ok) return true;
			if (res.status === 404) {
				setServerHas(false);
				return true;
			}
			return false;
		},
		[serverHasOnboarding],
	);

	const clearPending = useCallback(() => {
		setPendingGoal(null);
		void clearPendingGoal();
	}, []);

	const value = useMemo(
		() => ({
			load,
			retryLoad: () => {
				setLoad({ status: "loading" });
				setAttempt((n) => n + 1);
			},
			answers,
			setAnswers,
			serverHasOnboarding,
			persist,
			pendingGoal,
			clearPending,
		}),
		[
			load,
			answers,
			setAnswers,
			serverHasOnboarding,
			persist,
			pendingGoal,
			clearPending,
		],
	);
	return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useOnboarding(): Store {
	const store = useContext(Ctx);
	if (!store) throw new Error("useOnboarding needs <OnboardingProvider>");
	return store;
}

export const SAVE_ERROR =
	"That didn't save. Check your connection and try again.";

/**
 * Navigation for one step: progress, back, and "continue", which saves the
 * step's answer together with the next step key before moving on.
 */
export function useStep(key: OnboardingStep) {
	const router = useRouter();
	const { persist } = useOnboarding();
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const step = stepOf(key);
	const next = nextStep(key);
	const prev = prevStep(key);

	const goNext = useCallback(
		async (update: Omit<OnboardingUpdate, "step"> = {}) => {
			if (!next) return;
			setSaving(true);
			setError(null);
			const ok = await persist({ ...update, step: next.key });
			setSaving(false);
			if (!ok) {
				setError(SAVE_ERROR);
				return;
			}
			router.push(next.path as Href);
		},
		[next, persist, router],
	);

	const goBack = useCallback(() => {
		if (!prev) return;
		// Pops back to the previous step, or replaces when a resumed session
		// started further in and the previous step isn't on the stack.
		router.dismissTo(prev.path as Href);
	}, [prev, router]);

	return {
		progress: progress(key),
		skippable: step.skippable,
		canGoBack: prev !== null,
		goNext,
		goBack,
		saving,
		error,
		setError,
	};
}
