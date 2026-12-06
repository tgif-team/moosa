import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Location from "expo-location";
import * as SecureStore from "expo-secure-store";
import { useCallback, useState } from "react";
import {
	LAST_KNOWN_MAX_AGE_MS,
	LOCATION_SWITCH_KEY,
	type Position,
	readPosition,
} from "./location-core";

// The location switch (#147): off by default, kept on this phone only.
// Foreground permission only; the position is read when the app opens or
// comes to the front (moosa-open.ts) and for the demo nudge (demo.ts).

async function readSwitch(): Promise<boolean> {
	try {
		return (await SecureStore.getItemAsync(LOCATION_SWITCH_KEY)) === "on";
	} catch {
		return false;
	}
}

async function writeSwitch(on: boolean): Promise<void> {
	try {
		await SecureStore.setItemAsync(LOCATION_SWITCH_KEY, on ? "on" : "off");
	} catch {
		// The switch reads as off next time. Nothing is sent then.
	}
}

const toPosition = (fix: Location.LocationObject | null): Position | null =>
	fix ? { lat: fix.coords.latitude, lng: fix.coords.longitude } : null;

/**
 * Where the phone is, only when the switch is on and permission is granted;
 * otherwise, or after 4 s, or on any error, null. Never throws.
 */
export function currentPosition(): Promise<Position | null> {
	return readPosition({
		switchOn: readSwitch,
		permitted: async () =>
			(await Location.getForegroundPermissionsAsync()).granted,
		lastKnown: async () =>
			toPosition(
				await Location.getLastKnownPositionAsync({
					maxAge: LAST_KNOWN_MAX_AGE_MS,
				}),
			),
		current: async () =>
			toPosition(
				await Location.getCurrentPositionAsync({
					accuracy: Location.Accuracy.Balanced,
				}),
			),
	});
}

const switchKey = ["location-switch"] as const;

/**
 * The switch's state (`undefined` until read) and a setter. Turning it on asks
 * for permission; if that is refused the switch stays off and `denied` is set.
 * `setOn` resolves to where the switch ended up (true when on).
 */
export function useLocationSwitch() {
	const queryClient = useQueryClient();
	const query = useQuery({
		queryKey: switchKey,
		queryFn: readSwitch,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const [denied, setDenied] = useState(false);

	const setOn = useCallback(
		async (next: boolean): Promise<boolean> => {
			setDenied(false);
			let on = next;
			if (next) {
				try {
					on = (await Location.requestForegroundPermissionsAsync()).granted;
				} catch {
					on = false;
				}
				if (!on) setDenied(true);
			}
			queryClient.setQueryData(switchKey, on);
			await writeSwitch(on);
			return on;
		},
		[queryClient],
	);

	return { on: query.data, setOn, denied };
}
