import { PrivacyGroup } from "@/components/settings/PrivacyGroup";
import { GlassSheet, Text } from "@/components/ui";

// Privacy, opened from the "Privacy" row in Settings: the AI opt-ins (your
// purchases, your calendar), the location switch and how long conversations
// are kept. They used to sit open in Settings; here they get a page of their
// own. Each switch still saves at once.
export default function Privacy() {
	return (
		<GlassSheet variant="full" title="Privacy">
			<Text variant="body" tone="onDarkMuted">
				Choose what Moosa's AI may read. Each switch saves at once.
			</Text>
			<PrivacyGroup />
		</GlassSheet>
	);
}
