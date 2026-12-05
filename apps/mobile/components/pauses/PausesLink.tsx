import { useRouter } from "expo-router";
import { ListRow, Section } from "@/components/ui";

// The way in to the saved pauses from Today: one row under the timeline.
export function PausesLink() {
	const router = useRouter();
	return (
		<Section title="Look back">
			<ListRow
				title="Your pauses"
				subtitle="What you told MoosPause"
				onPress={() => router.push("/pauses")}
			/>
		</Section>
	);
}
