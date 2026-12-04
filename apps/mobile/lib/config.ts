import { Platform } from "react-native";

export const API_URL: string =
	process.env.EXPO_PUBLIC_API_URL ??
	(Platform.OS === "android"
		? "http://10.0.2.2:3001"
		: "http://localhost:3001");

export const DOTWIRE_URL: string =
	process.env.EXPO_PUBLIC_DOTWIRE_URL ??
	(Platform.OS === "android"
		? "http://10.0.2.2:8080"
		: "http://localhost:8080");
