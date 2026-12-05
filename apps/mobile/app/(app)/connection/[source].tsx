import { useLocalSearchParams } from "expo-router";
import { BankSheet } from "@/components/connections/BankSheet";
import { CalendarSheet } from "@/components/connections/CalendarSheet";
import { PauseSheet } from "@/components/connections/PauseSheet";
import { StatementSheet } from "@/components/connections/StatementSheet";

// One connection, in a glass sheet over the Connections list. The panel,
// blur and motion live in components/connections/Sheet.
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
