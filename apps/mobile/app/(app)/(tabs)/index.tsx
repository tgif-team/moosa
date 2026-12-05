import { StyleSheet } from "react-native";
import { Empty, Hero, Logo, Screen, Text } from "@/components/ui";
import { HERO_HEIGHT, space } from "@/lib/theme";

// Placeholder until the Today screen (#13) lands: score, contributors and the
// day's timeline replace everything in here.
export default function Today() {
	return (
		<Screen
			hero={
				<Hero height={HERO_HEIGHT / 2}>
					<Logo onDark size={28} />
					<Text variant="title" tone="onDark" style={styles.title}>
						Today
					</Text>
					<Text variant="body" tone="onDarkMuted">
						Your daily review is on its way.
					</Text>
				</Hero>
			}
		>
			<Empty title="Your purchases for the day will show up here." />
		</Screen>
	);
}

const styles = StyleSheet.create({
	title: { marginTop: space.xxl, marginBottom: space.xs },
});
