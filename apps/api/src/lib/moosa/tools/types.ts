import type { MoosaCard } from "@moosa/shared";
import type { ZodType } from "zod";
import type { AskPack, AskRefs, HistoryTurn } from "../ask";
import type { Lang } from "../period";

export type ToolCtx = {
	userId: string;
	at: Date;
	today: string;
	lang: Lang;
	calendar: boolean;
	question: string;
	earlier?: string;
	history: HistoryTurn[];
	pack: AskPack;
	refs: AskRefs;
};

export type ToolOutput = Record<string, unknown>;

export type ReadTool<A = unknown> = {
	kind: "read";
	name: string;
	description: string;
	args: ZodType<A>;
	run(args: A, ctx: ToolCtx): Promise<ToolOutput>;
};

export type WriteResult =
	| { card: MoosaCard }
	| { ask: string }
	| { picker: string }
	| { open: "questions" };

export type WriteTool<A = unknown> = {
	kind: "write";
	name: string;
	description: string;
	args: ZodType<A>;
	card(args: A, ctx: ToolCtx): Promise<WriteResult>;
};

export type AnyTool = ReadTool<any> | WriteTool<any>;
