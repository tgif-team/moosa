import { type Href, Redirect } from "expo-router";
import { resumeStep } from "@/lib/onboarding/flow";
import { useOnboarding } from "@/lib/onboarding/store";

// Entry point: picks up where the user left off (or starts at the first step).
export default function OnboardingStart() {
	const { load, answers } = useOnboarding();
	const resumeAt = load.status === "ready" ? load.resumeAt : null;
	const step = resumeStep(resumeAt, answers.draft.goalCards.length > 0);
	return <Redirect href={step.path as Href} />;
}
