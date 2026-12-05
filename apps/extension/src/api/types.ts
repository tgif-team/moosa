// Pause API contract, straight from the team's shared schemas
// (packages/shared/src/purchase-check.ts). Type-only imports: no zod is bundled.

export type {
	CreateGoal,
	Goal,
	Money,
	PurchaseCheckRequest,
	PurchaseCheckResponse,
	Reflection,
} from "@moosa/shared";

export type Alignment = "aligned" | "neutral" | "off_goal";
export type Decision = "continued" | "left";
