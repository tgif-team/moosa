import { useLocalSearchParams } from "expo-router";
import { ActivitiesSheet } from "@/components/settings/ActivitiesSheet";
import { UsualMonthSheet } from "@/components/settings/UsualMonthSheet";

// One answer from onboarding, in a glass sheet over the Settings hub. The
// panel, blur and motion live in components/connections/Sheet.
export default function ProfileSheet() {
	const { section } = useLocalSearchParams<{ section: string }>();
	return section === "month" ? <UsualMonthSheet /> : <ActivitiesSheet />;
}
