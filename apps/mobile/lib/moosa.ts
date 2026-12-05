import { useRoom } from "@dotwire/react";
import {
	MOOSA_SENDER_ID,
	type MoosaMessage,
	moosaMessageSchema,
} from "@moosa/shared";
import {
	type UseMutationResult,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { isRunningInExpoGo } from "expo";
import Constants from "expo-constants";
import { parseResponse } from "hono/client";
import { useEffect, useMemo, useRef } from "react";
import { api } from "./api";
import { authClient } from "./auth-client";
import { latestRefreshSeq } from "./inbox";
import { reviewKey } from "./review";
import { transactionsKey } from "./transactions";

export function useInboxId() {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	return useQuery({
		queryKey: ["chat-rooms", userId],
		queryFn: () => parseResponse(api.api.chat.rooms.$get()),
		enabled: userId !== undefined,
		select: (rooms) => rooms.inbox,
		staleTime: Number.POSITIVE_INFINITY,
	});
}

export function useGoalRoomId() {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	return useQuery({
		queryKey: ["goal-room", userId],
		queryFn: () => parseResponse(api.api.chat.rooms.$get()),
		enabled: userId !== undefined,
		select: (rooms) => rooms.goals,
		staleTime: Number.POSITIVE_INFINITY,
	});
}

export function useClearInbox(): UseMutationResult<
	{ cleared: number; failed: number },
	Error,
	void
> {
	return useMutation({
		mutationFn: () => parseResponse(api.api.chat.inbox.$delete()),
	});
}

export function useClearGoalChat(): UseMutationResult<
	{ cleared: number; failed: number },
	Error,
	void
> {
	return useMutation({
		mutationFn: () => parseResponse(api.api.chat.goals.$delete()),
	});
}

export function useMoosaInbox(
	inbox: string,
): { message: MoosaMessage; live: boolean } | null {
	const queryClient = useQueryClient();
	const { messages, status } = useRoom(inbox, { history: 50 });
	const latest = useMemo(() => {
		let best: { seq: number; message: MoosaMessage } | null = null;
		for (const m of messages) {
			if (m.senderId !== MOOSA_SENDER_ID) continue;
			let json: unknown;
			try {
				json = JSON.parse(m.content);
			} catch {
				continue;
			}
			const parsed = moosaMessageSchema.safeParse(json);
			if (parsed.success && (!best || m.seq > best.seq))
				best = { seq: m.seq, message: parsed.data };
		}
		return best;
	}, [messages]);
	const readyAt = useRef<number | null>(null);
	if (readyAt.current === null && status === "ready")
		readyAt.current = latest?.seq ?? 0;
	const seen = useRef<number | null>(null);
	const seq = latest?.seq ?? null;
	useEffect(() => {
		if (seq === null) return;
		if (seen.current !== null && seq > seen.current) {
			void queryClient.invalidateQueries({ queryKey: reviewKey });
			void queryClient.invalidateQueries({ queryKey: transactionsKey });
		}
		seen.current = seq;
	}, [seq, queryClient]);
	const refreshSeq = useMemo(() => latestRefreshSeq(messages), [messages]);
	const baseline = useRef<number | null>(null);
	useEffect(() => {
		if (baseline.current === null) {
			if (status === "ready") baseline.current = refreshSeq ?? 0;
			return;
		}
		if (refreshSeq === null || refreshSeq <= baseline.current) return;
		const timer = setTimeout(() => {
			baseline.current = refreshSeq;
			void queryClient.invalidateQueries({ queryKey: reviewKey });
			void queryClient.invalidateQueries({ queryKey: transactionsKey });
		}, 1000);
		return () => clearTimeout(timer);
	}, [status, refreshSeq, queryClient]);
	return latest
		? {
				message: latest.message,
				live: readyAt.current !== null && latest.seq > readyAt.current,
			}
		: null;
}

// Expo Go has no remote push since SDK 53, and even importing
// expo-notifications there logs a warning on every launch. So the module is
// loaded only here, and never inside Expo Go. Dev builds and release builds
// still register.
export function usePushRegistration(enabled: boolean) {
	const done = useRef(false);
	useEffect(() => {
		if (!enabled || done.current || isRunningInExpoGo()) return;
		done.current = true;
		(async () => {
			try {
				const Notifications = await import("expo-notifications");
				Notifications.setNotificationHandler({
					handleNotification: async () => ({
						shouldShowBanner: false,
						shouldShowList: false,
						shouldPlaySound: false,
						shouldSetBadge: false,
					}),
				});
				let { status } = await Notifications.getPermissionsAsync();
				if (status !== "granted")
					({ status } = await Notifications.requestPermissionsAsync());
				if (status !== "granted") return;
				const projectId =
					Constants.expoConfig?.extra?.eas?.projectId ??
					Constants.easConfig?.projectId;
				const { data: token } = await Notifications.getExpoPushTokenAsync(
					projectId ? { projectId } : undefined,
				);
				await parseResponse(api.api["push-token"].$post({ json: { token } }));
			} catch {
				done.current = false;
			}
		})();
	}, [enabled]);
}

export function relativeTime(iso: string, now = Date.now()): string {
	const mins = Math.round((now - new Date(iso).getTime()) / 60000);
	if (mins < 1) return "just now";
	if (mins < 60) return `${mins} min ago`;
	const hours = Math.round(mins / 60);
	if (hours < 24) return `${hours} h ago`;
	return `${Math.round(hours / 24)} d ago`;
}
