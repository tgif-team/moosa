// The live balance (#270) and safe-to-spend per day, for every screen.
import type { SignedMoney } from "@moosa/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { splitMoney } from "./display";
import { moneyKey } from "./money";

export const balanceKey = [...moneyKey, "balance"] as const;

const useUser = () => authClient.useSession().data?.user.id;

export function useBalance() {
	const userId = useUser();
	return useQuery({
		queryKey: [...balanceKey, userId],
		queryFn: () => parseResponse(api.api.balance.$get()),
		enabled: userId !== undefined,
		staleTime: 30_000,
	});
}

export function useSafeToSpend() {
	const userId = useUser();
	return useQuery({
		queryKey: [...balanceKey, "safe", userId],
		queryFn: () => parseResponse(api.api.balance.safe.$get()),
		enabled: userId !== undefined,
		staleTime: 60_000,
	});
}

/** The user says what they have; everything that shows money refreshes. */
export function useSetBalance() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (amount: number) =>
			parseResponse(api.api.balance.$put({ json: { amount } })),
		onSuccess: () => qc.invalidateQueries({ queryKey: moneyKey }),
	});
}

export function useClearBalance() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: () => parseResponse(api.api.balance.$delete()),
		onSuccess: () => qc.invalidateQueries({ queryKey: moneyKey }),
	});
}

const MINUS = "−";

/** "−4 090", "+21 700", "84 236": a value and its unit, a real minus. */
export function splitSigned(
	m: SignedMoney,
	{ plus = false }: { plus?: boolean } = {},
): { value: string; unit: string; negative: boolean } {
	const n = Number(m.amount);
	const { value, unit } = splitMoney({
		amount: Math.abs(n).toFixed(2),
		currency: m.currency,
	});
	const rounded = m.currency === "HUF" ? Math.round(n) : n;
	const sign = rounded < 0 ? MINUS : plus && rounded > 0 ? "+" : "";
	return { value: `${sign}${value}`, unit, negative: rounded < 0 };
}

export function formatSigned(
	m: SignedMoney,
	opts: { plus?: boolean } = {},
): string {
	const { value, unit } = splitSigned(m, opts);
	return `${value} ${unit}`;
}

/**
 * What the user typed, as forints: "22 488", "22.488,36", "-1 200" all read.
 * Null when it isn't a number.
 */
export function parseAmount(text: string): number | null {
	const t = text.replace(/[\s ]/g, "").replace(/ft$/i, "");
	if (!t) return null;
	const neg = /^[-−]/.test(t);
	const body = t.replace(/^[-−+]/, "");
	// A comma or dot followed by exactly 1–2 digits at the end is the decimal mark.
	const m = body.match(/^(.*?)[.,](\d{1,2})$/);
	const whole = (m ? (m[1] as string) : body).replace(/[.,]/g, "");
	if (!/^\d+$/.test(whole)) return null;
	const n = Number(`${whole}.${m ? m[2] : "0"}`);
	return neg ? -n : n;
}
