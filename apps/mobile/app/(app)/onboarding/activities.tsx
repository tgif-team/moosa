import { ACTIVITY_LIMITS } from "@moosa/shared";
import { useEffect, useRef, useState } from "react";
import { ChipInput } from "@/components/onboarding/ChipInput";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { errorText, LATER } from "@/lib/connections-data";
import { ACTIVITY_CHIPS } from "@/lib/onboarding/calendar";
import { chipsToSave, needsSave } from "@/lib/onboarding/chip-input";
import { useStep } from "@/lib/onboarding/store";
import { useActivities, useSaveActivities } from "@/lib/settings-data";

const FULL = `You can pick up to ${ACTIVITY_LIMITS.maxChips}. Take one off first.`;

// The picked presets plus one more, in the list's order.
const inOrder = (picked: readonly string[], chip: string) =>
	ACTIVITY_CHIPS.filter((c) => c === chip || picked.includes(c));

// "What do you do?": the activity chips plus your own, saved with the same
// call as Settings' "What you do". The limit is on the total, so your own
// chips get what the picked presets leave. Saved answers (a resumed or
// returning user) fill the chips once, unless you already touched them.
export default function ActivitiesStep() {
	const step = useStep("activities");
	const query = useActivities();
	const save = useSaveActivities();
	const saved = query.data;
	const [picked, setPicked] = useState<string[]>([]);
	const [own, setOwn] = useState<string[]>([]);
	const [typed, setTyped] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const touched = useRef(false);
	const seeded = useRef(false);

	useEffect(() => {
		if (!saved || seeded.current) return;
		seeded.current = true;
		if (touched.current) return;
		const standard = ACTIVITY_CHIPS as readonly string[];
		setPicked(ACTIVITY_CHIPS.filter((c) => saved.chips.includes(c)));
		setOwn(saved.chips.filter((c) => !standard.includes(c)));
	}, [saved]);

	const limits = {
		maxLength: ACTIVITY_LIMITS.maxChipLength,
		maxChips: ACTIVITY_LIMITS.maxChips - picked.length,
		fullMessage: FULL,
	};

	function toggle(chip: string): boolean {
		touched.current = true;
		if (picked.includes(chip)) {
			setPicked(picked.filter((c) => c !== chip));
			return true;
		}
		if (picked.length + own.length >= ACTIVITY_LIMITS.maxChips) {
			setError(FULL);
			return false;
		}
		setPicked(inOrder(picked, chip));
		return true;
	}

	async function keep() {
		setError(null);
		const res = chipsToSave(picked, own, typed, ACTIVITY_CHIPS, {
			maxLength: ACTIVITY_LIMITS.maxChipLength,
			maxChips: ACTIVITY_LIMITS.maxChips,
			fullMessage: FULL,
		});
		if ("full" in res) {
			setError(res.full);
			return;
		}
		// What is kept is what Back shows: typed words are now a chip.
		const keepOwn = () => {
			setPicked(ACTIVITY_CHIPS.filter((c) => res.chips.includes(c)));
			setOwn(
				res.chips.filter(
					(c) => !(ACTIVITY_CHIPS as readonly string[]).includes(c),
				),
			);
			setTyped("");
		};
		if (!needsSave(res.chips, saved?.chips ?? [])) {
			keepOwn();
			await step.goNext();
			return;
		}
		setSaving(true);
		try {
			await save.mutateAsync({ chips: res.chips, note: saved?.note ?? "" });
		} catch (e) {
			setSaving(false);
			setError(errorText(e, LATER));
			return;
		}
		setSaving(false);
		keepOwn();
		await step.goNext();
	}

	const busy = saving || step.saving;

	return (
		<StepScreen
			scene={0}
			title="What do you do?"
			progress={step.progress}
			onBack={busy ? () => {} : step.goBack}
			onSkip={() => {
				if (!busy) void step.goNext();
			}}
			primary={{
				label: "Continue",
				onPress: keep,
				loading: busy,
			}}
			error={error ?? step.error}
		>
			<ChipInput
				groupLabel="What you do"
				options={ACTIVITY_CHIPS}
				selected={picked}
				onToggle={toggle}
				custom={own}
				onCustomChange={(next) => {
					touched.current = true;
					setOwn(next);
				}}
				typed={typed}
				onTypedChange={(t) => {
					touched.current = true;
					setTyped(t);
				}}
				limits={limits}
				fieldLabel="Add your own"
				placeholder="Climbing, choir, night shifts"
				onError={setError}
			/>
		</StepScreen>
	);
}
