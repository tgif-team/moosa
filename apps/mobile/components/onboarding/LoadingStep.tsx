import { useEffect, useRef } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { Hero, type HeroScene, Loading, OnDark } from "@/components/ui";
import { space } from "@/lib/theme";
import { TopBar } from "./StepScreen";

// An in-between page: the night sky, the usual top bar and the pulsing mark
// centred, with no title, why, progress or buttons. `label` is what a screen
// reader hears in their place.
export function LoadingStep({
	label,
	scene = 0,
	onBack,
	onSkip,
	delay = 0,
}: {
	label: string;
	scene?: HeroScene;
	onBack?: () => void;
	onSkip?: () => void;
	delay?: number;
}) {
	// A label that changes while the loader is up is read out once.
	const first = useRef(true);
	useEffect(() => {
		if (first.current) {
			first.current = false;
			return;
		}
		AccessibilityInfo.announceForAccessibility(label);
	}, [label]);
	return (
		<Hero fill scene={scene}>
			<OnDark.Provider value>
				<View style={styles.frame}>
					<TopBar onBack={onBack} onSkip={onSkip} />
					<View style={styles.center}>
						<Loading label={label} delay={delay} quiet />
					</View>
				</View>
			</OnDark.Provider>
		</Hero>
	);
}

const styles = StyleSheet.create({
	frame: { flex: 1, marginBottom: -space.xxl },
	center: { flex: 1, alignItems: "center", justifyContent: "center" },
});
