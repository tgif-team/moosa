import { NotificationsGroup } from "@/components/settings/NotificationsGroup";
import { GlassSheet, Text } from "@/components/ui";

// Notifications, opened from the "Notifications" row in Settings: which
// pushes Moosa sends. Each switch saves at once.
export default function Notifications() {
	return (
		<GlassSheet variant="full" title="Notifications">
			<Text variant="body" tone="onDarkMuted">
				Choose what Moosa may send you. Each switch saves at once.
			</Text>
			<NotificationsGroup />
		</GlassSheet>
	);
}
