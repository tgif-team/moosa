import { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import MapView, { Marker } from "react-native-maps";
import { Text } from "@/components/ui";
import { alpha, colors, radius, space } from "@/lib/theme";

type Point = { lat: number | null; lng: number | null; name: string };
type LatLng = { latitude: number; longitude: number };

const HEIGHT = 176;
const FIT = { top: 56, right: 64, bottom: 72, left: 64 };

const at = (p: Point): LatLng | null =>
	p.lat !== null && p.lng !== null
		? { latitude: p.lat, longitude: p.lng }
		: null;

/**
 * The usual spot (muted) and the picked place (lilac), both in view. A quiet
 * picture, not a map to explore: it does not pan or zoom, and the walking
 * route opens in Maps. Without the place's coordinates it is not drawn.
 */
export function NudgeMap({
	usual,
	place,
	walkMinutes,
}: {
	usual: Point;
	place: Point;
	walkMinutes: number;
}) {
	const map = useRef<MapView>(null);
	const from = at(usual);
	const to = at(place);
	const key = to ? `${to.latitude},${to.longitude}` : "";

	// Re-frame both pins whenever the picked place changes.
	// biome-ignore lint/correctness/useExhaustiveDependencies: keyed by the place
	useEffect(() => {
		if (!to) return;
		map.current?.fitToCoordinates(from ? [from, to] : [to], {
			edgePadding: FIT,
			animated: true,
		});
	}, [key]);

	if (!to) return null;
	const points = from ? [from, to] : [to];
	const mid = {
		latitude: points.reduce((s, p) => s + p.latitude, 0) / points.length,
		longitude: points.reduce((s, p) => s + p.longitude, 0) / points.length,
	};

	return (
		<View
			accessible
			accessibilityRole="image"
			accessibilityLabel={`Map: ${place.name}, a ${walkMinutes} minute walk from ${usual.name}.`}
			style={styles.frame}
		>
			<MapView
				ref={map}
				style={StyleSheet.absoluteFill}
				userInterfaceStyle="dark"
				initialRegion={{
					...mid,
					latitudeDelta: 0.006,
					longitudeDelta: 0.006,
				}}
				onMapReady={() =>
					map.current?.fitToCoordinates(points, {
						edgePadding: FIT,
						animated: false,
					})
				}
				scrollEnabled={false}
				zoomEnabled={false}
				rotateEnabled={false}
				pitchEnabled={false}
				toolbarEnabled={false}
				showsPointsOfInterests={false}
				showsCompass={false}
				showsScale={false}
				showsTraffic={false}
				importantForAccessibility="no-hide-descendants"
				accessibilityElementsHidden
			>
				{from ? (
					<Marker
						coordinate={from}
						anchor={{ x: 0.5, y: 0.5 }}
						tracksViewChanges={false}
					>
						<Pin label={usual.name} />
					</Marker>
				) : null}
				<Marker coordinate={to} anchor={{ x: 0.5, y: 0.5 }} key={key}>
					<Pin label={place.name} picked />
				</Marker>
			</MapView>
		</View>
	);
}

/** A dot with its name under it, so the two pins differ by more than colour. */
function Pin({ label, picked = false }: { label: string; picked?: boolean }) {
	return (
		<View style={styles.pin}>
			<View style={[styles.dot, picked ? styles.dotPicked : styles.dotUsual]} />
			<View
				style={[styles.label, picked ? styles.labelPicked : styles.labelUsual]}
			>
				<Text
					variant="tag"
					numberOfLines={1}
					style={{ color: picked ? colors.text : colors.onDarkMuted }}
				>
					{label}
				</Text>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	frame: {
		height: HEIGHT,
		borderRadius: radius.md,
		overflow: "hidden",
		backgroundColor: colors.onDarkTrack,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
	pin: { alignItems: "center", gap: space.xs, paddingTop: 22 },
	dot: { borderRadius: radius.pill, borderWidth: 2 },
	dotPicked: {
		width: 16,
		height: 16,
		backgroundColor: colors.lilac,
		borderColor: colors.onDark,
	},
	dotUsual: {
		width: 12,
		height: 12,
		backgroundColor: alpha(colors.ink, 0.6),
		borderColor: colors.onDarkFaint,
	},
	label: {
		borderRadius: radius.pill,
		paddingHorizontal: space.sm,
		paddingVertical: 2,
		maxWidth: 140,
	},
	labelPicked: { backgroundColor: colors.lilac },
	labelUsual: { backgroundColor: alpha(colors.ink, 0.7) },
});
