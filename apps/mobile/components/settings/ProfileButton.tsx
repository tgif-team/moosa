import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { Avatar, Icon } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { initials } from "@/lib/settings-hub";
import { colors, space } from "@/lib/theme";

const SIZE = 32;
// Both are 32pt; reach 44pt without growing them. Between the two the slop
// is split, so their tap areas meet without overlapping.
const SLOP = (44 - SIZE) / 2;
const HALF_GAP = space.sm / 2;
const ADD_SLOP = { top: SLOP, bottom: SLOP, left: SLOP, right: HALF_GAP };
const AVATAR_SLOP = { top: SLOP, bottom: SLOP, left: HALF_GAP, right: SLOP };

// The top right of every tab's hero: "+" to add anything (#236), then the
// way into Settings, the person's initials. Holding the initials opens the
// demo controls: a hidden way in for the hackathon demo, not a control of
// the product, so screen readers only hear "Settings".
export function ProfileButton() {
	const router = useRouter();
	const { data } = authClient.useSession();
	return (
		<View style={styles.row}>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel="Add"
				hitSlop={ADD_SLOP}
				onPress={() => router.push("/add")}
				style={({ pressed }) => [styles.add, pressed && styles.addPressed]}
			>
				<Icon name="plus" size={15} weight="semibold" color={colors.onDark} />
			</Pressable>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel="Settings"
				hitSlop={AVATAR_SLOP}
				onPress={() => router.push("/settings")}
				onLongPress={() => router.push("/demo")}
				delayLongPress={500}
				style={({ pressed }) => pressed && styles.pressed}
			>
				<Avatar
					initials={initials(data?.user.name, data?.user.email)}
					size={SIZE}
				/>
			</Pressable>
		</View>
	);
}

const styles = StyleSheet.create({
	row: { flexDirection: "row", alignItems: "center", gap: space.sm },
	add: {
		width: SIZE,
		height: SIZE,
		borderRadius: SIZE / 2,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.onDarkTrack,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
	addPressed: { transform: [{ scale: 0.95 }], opacity: 0.8 },
	pressed: { opacity: 0.7 },
});
