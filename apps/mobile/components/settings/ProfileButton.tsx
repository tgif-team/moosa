import { useRouter } from "expo-router";
import { Pressable, StyleSheet } from "react-native";
import { Avatar } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { initials } from "@/lib/settings-hub";

// The way into Settings from every tab: the person's initials, top right.
// Holding it opens the demo controls: a hidden way in for the hackathon demo,
// not a control of the product, so screen readers only hear "Settings".
export function ProfileButton() {
	const router = useRouter();
	const { data } = authClient.useSession();
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel="Settings"
			// The avatar is 32pt; reach 44pt without growing it.
			hitSlop={6}
			onPress={() => router.push("/settings")}
			onLongPress={() => router.push("/demo")}
			delayLongPress={500}
			style={({ pressed }) => pressed && styles.pressed}
		>
			<Avatar
				initials={initials(data?.user.name, data?.user.email)}
				size={32}
			/>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	pressed: { opacity: 0.7 },
});
