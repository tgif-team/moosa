import type { CreateGoal } from "@moosa/shared";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Card, PillTabs, Text } from "@/components/ui";
import { describeGoal, formatDate } from "@/lib/display";
import {
	addMonths,
	amountDigits,
	type CardErrors,
	DEADLINES,
	groupDigits,
	PERIODS,
	wholeAmount,
	withRhythm,
} from "@/lib/onboarding/goals";
import { space } from "@/lib/theme";
import { Chip } from "./Chip";
import { Field } from "./Field";

export type GoalCardEditorProps = {
	card: CreateGoal;
	onChange: (card: CreateGoal) => void;
	/** Leave out to hide the Remove link. */
	onRemove?: () => void;
	open: boolean;
	onToggleOpen: () => void;
	today: string;
	/** Shown once the user tried to continue with this card unfinished. */
	errors?: CardErrors;
	/**
	 * When given (null included), replaces the Edit and Remove links, so a
	 * screen can put its own actions in the card (Moosa's goal card).
	 */
	footer?: ReactNode;
};

const PERIOD_LABELS = PERIODS.map((p) => p.label);

const RHYTHMS = [
	{ label: "Once", every: null },
	{ label: "Every week", every: "week" },
	{ label: "Every month", every: "month" },
] as const;

// One drafted goal. Closed: the goal as one sentence plus the user's words.
// Open: the fields that goal type has, each with a plain label.
export function GoalCardEditor({
	card,
	onChange,
	onRemove,
	open,
	onToggleOpen,
	today,
	errors = {},
	footer,
}: GoalCardEditorProps) {
	const { kind, title } = describeGoal(card);
	const incomplete = Object.keys(errors).length > 0;
	return (
		<Card style={styles.card}>
			<Text variant="label">{kind}</Text>
			<Text variant="amount">{title}</Text>
			{card.originalWords && !open ? (
				<Text variant="body" tone="muted" numberOfLines={2}>
					{card.originalWords}
				</Text>
			) : null}
			{incomplete && !open ? (
				<Text variant="label" tone="danger">
					A detail is missing. Tap Edit to finish this goal.
				</Text>
			) : null}

			{open ? (
				<Fields card={card} onChange={onChange} today={today} errors={errors} />
			) : null}

			{footer !== undefined ? (
				footer
			) : (
				<View style={styles.actions}>
					<CardLink
						label={open ? "Done editing" : "Edit"}
						onPress={onToggleOpen}
						hint={`${open ? "Close" : "Edit"} the goal: ${title}`}
					/>
					{onRemove ? (
						<CardLink
							label="Remove"
							onPress={onRemove}
							hint={`Remove the goal: ${title}`}
						/>
					) : null}
				</View>
			)}
		</Card>
	);
}

function Fields({
	card,
	onChange,
	today,
	errors,
}: {
	card: CreateGoal;
	onChange: (card: CreateGoal) => void;
	today: string;
	errors: CardErrors;
}) {
	const words = (
		<Field
			onCard
			label="Title"
			lines={2}
			value={card.originalWords}
			onChangeText={(originalWords) => onChange({ ...card, originalWords })}
			error={errors.originalWords}
			maxLength={1000}
		/>
	);
	switch (card.type) {
		case "limit":
			return (
				<View style={styles.fields}>
					<Field
						onCard
						label="Spending on"
						placeholder="e.g. delivery"
						value={card.subject}
						onChangeText={(subject) => onChange({ ...card, subject })}
						error={errors.subject}
						maxLength={80}
					/>
					<AmountField
						label="Up to (Ft)"
						amount={card.cap.amount}
						onChange={(amount) =>
							onChange({ ...card, cap: { ...card.cap, amount } })
						}
						error={errors.amount}
					/>
					<View style={styles.group}>
						<Text variant="label">Every</Text>
						<PillTabs
							options={PERIOD_LABELS}
							value={
								PERIODS.find((p) => p.key === card.period)?.label ?? "Week"
							}
							onChange={(label) => {
								const period = PERIODS.find((p) => p.label === label)?.key;
								if (period) onChange({ ...card, period });
							}}
						/>
					</View>
					{words}
				</View>
			);
		case "swap":
			return (
				<View style={styles.fields}>
					<Field
						onCard
						label="When"
						placeholder="e.g. on gym days"
						value={card.situation}
						onChangeText={(situation) => onChange({ ...card, situation })}
						error={errors.situation}
						maxLength={80}
					/>
					<Field
						onCard
						label="Instead of"
						placeholder="e.g. fast food"
						value={card.avoid}
						onChangeText={(avoid) => onChange({ ...card, avoid })}
						error={errors.avoid}
						maxLength={80}
					/>
					<Field
						onCard
						label="You could pick"
						placeholder="e.g. a proper meal"
						value={card.prefer}
						onChangeText={(prefer) => onChange({ ...card, prefer })}
						error={errors.prefer}
						maxLength={80}
					/>
					{words}
				</View>
			);
		case "save_toward":
			return (
				<View style={styles.fields}>
					<AmountField
						label="Save (Ft)"
						amount={card.target.amount}
						onChange={(amount) =>
							onChange({ ...card, target: { ...card.target, amount } })
						}
						error={errors.amount}
					/>
					<View style={styles.group}>
						<View style={styles.chips}>
							{RHYTHMS.map((r) => (
								<Chip
									key={r.label}
									role="radio"
									label={r.label}
									selected={(card.every ?? null) === r.every}
									onPress={() => onChange(withRhythm(card, r.every, today))}
								/>
							))}
						</View>
						<Text variant="label">
							{card.every ? `Every ${card.every}` : `By ${formatDate(card.by)}`}
						</Text>
						<View style={styles.chips}>
							{DEADLINES.map((d) => {
								const by = addMonths(today, d.months);
								return (
									<Chip
										key={d.label}
										role="radio"
										label={d.label}
										selected={!card.every && card.by === by}
										onPress={() =>
											onChange({
												...card,
												by,
												every: undefined,
												until: undefined,
											})
										}
									/>
								);
							})}
						</View>
						{errors.by ? (
							<Text variant="label" tone="danger">
								{errors.by}
							</Text>
						) : null}
					</View>
					{words}
				</View>
			);
	}
}

function AmountField({
	label,
	amount,
	onChange,
	error,
}: {
	label: string;
	amount: string;
	onChange: (amount: string) => void;
	error?: string;
}) {
	return (
		<Field
			onCard
			label={label}
			placeholder="e.g. 10 000"
			keyboardType="number-pad"
			value={groupDigits(wholeAmount(amount))}
			onChangeText={(text) => onChange(amountDigits(text))}
			error={error}
		/>
	);
}

function CardLink({
	label,
	onPress,
	hint,
}: {
	label: string;
	onPress: () => void;
	hint: string;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={hint}
			onPress={onPress}
			hitSlop={4}
			style={({ pressed }) => [styles.link, pressed && styles.pressed]}
		>
			<Text variant="amount" tone="muted">
				{label}
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.xs },
	fields: { gap: space.md, marginTop: space.md },
	group: { gap: space.sm },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	actions: { flexDirection: "row", gap: space.xl, marginTop: space.xs },
	link: { minHeight: 44, justifyContent: "center" },
	pressed: { opacity: 0.6 },
});
