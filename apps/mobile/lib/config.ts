// The team's deployed server. It is updated on every push to main and has all
// API keys configured, so nobody needs a local API or database to run the app.
// To use a local API instead, set EXPO_PUBLIC_API_URL (for example
// http://localhost:3001, or http://10.0.2.2:3001 from the Android emulator) and
// EXPO_PUBLIC_DOTWIRE_URL (http://localhost:8080) before starting Expo.
export const API_URL: string =
	process.env.EXPO_PUBLIC_API_URL ?? "https://aibuilders.pasztormark.dev";

export const DOTWIRE_URL: string =
	process.env.EXPO_PUBLIC_DOTWIRE_URL ??
	"https://chat.aibuilders.pasztormark.dev";
