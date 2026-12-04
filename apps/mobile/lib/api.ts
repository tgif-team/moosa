import type { AppType } from "@moosa/api";
import { hc } from "hono/client";
import { authClient } from "./auth-client";
import { API_URL } from "./config";

export const api = hc<AppType>(API_URL, {
	headers: async () => ({ Cookie: await authClient.getCookie() }),
	init: { credentials: "omit" },
});
