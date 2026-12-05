import type { DotwireHostClient } from "@dotwire/host";

export type ClearClient = Pick<
	DotwireHostClient,
	"getMessages" | "redactMessage"
>;
export type ClearResult = { cleared: number; failed: number };

export const CLEAR_PAGE = 100;
export const CLEAR_TRIES = 3;

const wait = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function clearRoom(
	client: ClearClient,
	roomId: string,
	asUserId: string,
	sleep: (ms: number) => Promise<void> = wait,
): Promise<ClearResult> {
	const result: ClearResult = { cleared: 0, failed: 0 };
	let beforeSeq: number | undefined;
	for (;;) {
		const page = await client.getMessages(roomId, {
			asUserId,
			beforeSeq,
			limit: CLEAR_PAGE,
		});
		if (page.messages.length === 0) break;
		const seqs = page.messages.map((m) => m.seq).sort((a, b) => a - b);
		for (const seq of seqs)
			await redactWithRetry(client, roomId, seq, sleep, result);
		beforeSeq = seqs[0];
		if (!page.hasMore) break;
	}
	return result;
}

async function redactWithRetry(
	client: ClearClient,
	roomId: string,
	seq: number,
	sleep: (ms: number) => Promise<void>,
	result: ClearResult,
): Promise<void> {
	for (let attempt = 1; ; attempt++) {
		try {
			await client.redactMessage(roomId, seq);
			result.cleared++;
			return;
		} catch (e) {
			const { kind, code, retryAfterMs } = e as {
				kind?: string;
				code?: string;
				retryAfterMs?: number;
			};
			if (kind === "RateLimited" && attempt < CLEAR_TRIES) {
				await sleep(retryAfterMs ?? 1000);
				continue;
			}
			result.failed++;
			console.warn("[chat] redact refused", code ?? kind);
			return;
		}
	}
}
