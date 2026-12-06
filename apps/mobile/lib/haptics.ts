import * as Haptics from "expo-haptics";

export function tap(): void {
	Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

export function settled(): void {
	Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
		() => {},
	);
}
