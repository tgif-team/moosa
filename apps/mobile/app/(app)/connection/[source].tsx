import { useLocalSearchParams } from "expo-router";
import { BankSheet } from "@/components/connections/BankSheet";
import { CalendarSheet } from "@/components/connections/CalendarSheet";
import { PauseSheet } from "@/components/connections/PauseSheet";
import { StatementSheet } from "@/components/connections/StatementSheet";

// One connection, in a sheet that slides up over the Settings list. The
// sheet itself (form sheet, grabber, sized to its content) is set in the
// app layout.
export default function ConnectionSheet() {
	const { source } = useLocalSearchParams<{ source: string }>();
	switch (source) {
		case "bank":
			return <BankSheet />;
		case "calendar":
			return <CalendarSheet />;
		case "statement":
			return <StatementSheet />;
		default:
			return <PauseSheet />;
	}
}
