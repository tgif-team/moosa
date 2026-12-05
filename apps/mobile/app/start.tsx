import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
	GOAL_QUESTION,
	GOAL_WHY,
	GoalWords,
} from "@/components/onboarding/GoalWords";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { signedOutProgress } from "@/lib/onboarding/flow";
import { canDraft } from "@/lib/onboarding/goals";
import { type PendingGoal, REGISTER_FROM_GOAL } from "@/lib/onboarding/pending";
import {
	readPendingGoal,
	writePendingGoal,
} from "@/lib/onboarding/pending-store";

// The signed-out half of the goal step (#12): the user says what they want
// before being asked for an account. The words stay on the device (no server
// call yet) and become goal cards right after sign-up.
export default function GoalWordsScreen() {
	const router = useRouter();
	const [chips, setChips] = useState<string[]>([]);
	const [text, setText] = useState("");
	const latest = useRef<PendingGoal>({ chips, text });
	latest.current = { chips, text };
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const touched = useRef(false);

	// Back from sign-up, or after a restart: pick up what was already given,
	// unless the user started typing before it loaded.
	useEffect(() => {
		let live = true;
		readPendingGoal().then((p) => {
			if (!live || !p || touched.current) return;
			setChips(p.chips);
			setText(p.text);
		});
		return () => {
			live = false;
		};
	}, []);

	// Saves shortly after each change, and right away when leaving the screen.
	useEffect(
		() => () => {
			if (timer.current) {
				clearTimeout(timer.current);
				void writePendingGoal(latest.current);
			}
		},
		[],
	);

	function change(next: PendingGoal) {
		touched.current = true;
		setChips(next.chips);
		setText(next.text);
		if (timer.current) clearTimeout(timer.current);
		timer.current = setTimeout(() => {
			timer.current = null;
			void writePendingGoal(next);
		}, 400);
	}

	async function save() {
		if (timer.current) {
			clearTimeout(timer.current);
			timer.current = null;
		}
		await writePendingGoal(latest.current);
	}

	async function next() {
		await save();
		router.push({
			pathname: "/register",
			params: { from: REGISTER_FROM_GOAL },
		});
	}

	async function haveAccount() {
		await save();
		router.push("/login");
	}

	return (
		<StepScreen
			title={GOAL_QUESTION}
			why={GOAL_WHY}
			progress={signedOutProgress("goal_words")}
			onBack={() =>
				router.canGoBack() ? router.back() : router.replace("/welcome")
			}
			primary={{
				label: "Continue",
				onPress: next,
				disabled: !canDraft(chips, text),
			}}
			secondary={{ label: "I already have an account", onPress: haveAccount }}
		>
			<GoalWords
				chips={chips}
				onChipsChange={(c) => change({ chips: c, text })}
				text={text}
				onTextChange={(t) => change({ chips, text: t })}
			/>
		</StepScreen>
	);
}
