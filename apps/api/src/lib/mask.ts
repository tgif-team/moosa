const BANNED_WORDS = /\b(fuck|shit|bitch|asshole|cunt)\b/gi;

export const maskSwears = (content: string): string =>
	content.replace(BANNED_WORDS, (w) => "*".repeat(w.length));
