import type { ReviewTodayResponse } from "@moosa/shared";

export type TextFile = {
	exists: boolean;
	textSync(): string;
	write(content: string): void | Promise<void>;
	delete(): void;
};

type Stored = { userId: string; data: ReviewTodayResponse };

export function createTodayCache(file: TextFile) {
	return {
		read(userId: string, date: string): ReviewTodayResponse | undefined {
			try {
				if (!file.exists) return undefined;
				const stored = JSON.parse(file.textSync()) as Stored;
				if (stored.userId !== userId || stored.data.date !== date)
					return undefined;
				return stored.data;
			} catch {
				return undefined;
			}
		},
		write(userId: string, data: ReviewTodayResponse) {
			try {
				const content = JSON.stringify({ userId, data } satisfies Stored);
				Promise.resolve(file.write(content)).catch(() => {});
			} catch {}
		},
		clear() {
			try {
				file.delete();
			} catch {}
		},
	};
}
