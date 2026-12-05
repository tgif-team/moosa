import { useRouter } from "expo-router";
import { ListRow, Section } from "@/components/ui";

export function AskMoosaLink() {
	const router = useRouter();
	return (
		<Section title="Moosa">
			<ListRow
				title="Ask Moosa"
				subtitle="Questions about your own days"
				onPress={() => router.push("/moosa")}
			/>
		</Section>
	);
}
