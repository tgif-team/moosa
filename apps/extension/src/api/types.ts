// MoosPause API contract.
// TODO: replace these local types with imports from `@moosa/shared`
// (packages/shared/src/purchase-check.ts) once that file is merged.
// The shapes below are fixed by the team; keep them in sync until then.

export type PurchaseItem = {
	name: string;
	price?: number;
	quantity?: number;
};

/** Body of `POST /api/purchase-check`. */
export type PurchaseCheckRequest = {
	site: string;
	pageTitle: string;
	items: PurchaseItem[];
	total?: number;
	currency?: string;
};

export type Alignment = "aligned" | "neutral" | "off_goal";

/** Response of `POST /api/purchase-check`. */
export type PurchaseCheckResponse = {
	id: string;
	alignment: Alignment;
	question: string;
	goalWords?: string;
};

export type Decision = "continued" | "left";

/** Body of `POST /api/purchase-check/:id/reflection`. */
export type ReflectionRequest = {
	reason: string;
	decision: Decision;
};
