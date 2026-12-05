import { StyleSheet } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

const loader = require("../../assets/images/ai.gif");

export function Typing() {
	return (
		<Animated.Image
			entering={FadeIn.duration(200)}
			accessibilityLabel="Moosa is typing"
			source={loader}
			style={styles.loader}
		/>
	);
}

const styles = StyleSheet.create({
	loader: { width: 36, height: 36 },
});
