import { Image } from "react-native";

const sources = {
	mark: require("../../assets/images/logo-mark-ink.png"),
	markOnDark: require("../../assets/images/logo-mark.png"),
	wordmark: require("../../assets/images/logo-wordmark-ink.png"),
	wordmarkOnDark: require("../../assets/images/logo-wordmark.png"),
};

const WORDMARK_RATIO = 160 / 45;

export type LogoProps = {
	variant?: "mark" | "wordmark";
	onDark?: boolean;
	size?: number;
	/** The image has loaded (or failed to). */
	onLoadEnd?: () => void;
};

export function Logo({
	variant = "mark",
	onDark = false,
	size,
	onLoadEnd,
}: LogoProps) {
	const height = size ?? (variant === "mark" ? 32 : 24);
	const width = variant === "mark" ? height : height * WORDMARK_RATIO;
	const source =
		variant === "mark"
			? onDark
				? sources.markOnDark
				: sources.mark
			: onDark
				? sources.wordmarkOnDark
				: sources.wordmark;
	return (
		<Image
			source={source}
			style={{ width, height }}
			resizeMode="contain"
			onLoadEnd={onLoadEnd}
			accessibilityRole="image"
			accessibilityLabel="Moosa"
		/>
	);
}
