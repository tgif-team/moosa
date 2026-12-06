import {
	MANUAL_PURCHASE_WHAT_MAX,
	type PurchaseContextKind,
} from "@moosa/shared";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Chip } from "@/components/onboarding/Chip";
import { Field } from "@/components/onboarding/Field";
import { Button, PillTabs, Text } from "@/components/ui";
import {
	addCopy,
	amountDigits,
	amountError,
	amountShown,
	purchaseBody,
	WHEN_OPTIONS,
	type When,
	whatError,
} from "@/lib/add";
import { useAddPurchase } from "@/lib/add-data";
import { purchaseTime } from "@/lib/days-data";
import { dayName, shiftDate } from "@/lib/days-plan";
import { localDate } from "@/lib/display";
import { settled, tap } from "@/lib/haptics";
import { CONTEXT_CHOICES, contextCopy } from "@/lib/purchase-context-copy";
import { space, type } from "@/lib/theme";

// Room under the words field kept in view while typing: the pickers and the
// button below it.
const REVEAL_BELOW = 220;

/**
 * A purchase the bank didn't send (#236): how much, what, when, and if you
 * like what it was. The amount field opens with the keyboard, so cash is two
 * taps from any tab plus typing. Mistakes show only after a tap on Add.
 */
export function PurchaseForm({
	onDone,
	date = null,
}: {
	onDone: () => void;
	/** A day picked on Your days (#268): an older one fixes the date. */
	date?: string | null;
}) {
	const add = useAddPurchase();
	const today = localDate(new Date());
	// Today and yesterday keep the pills; an older day is that day, no time.
	const older = date !== null && date < shiftDate(today, -1) ? date : null;
	const [digits, setDigits] = useState("");
	const [what, setWhat] = useState("");
	const [when, setWhen] = useState<When>(
		date === shiftDate(today, -1) ? "Yesterday" : "Now",
	);
	const [kind, setKind] = useState<PurchaseContextKind | null>(null);
	const [tried, setTried] = useState(false);

	const submit = () => {
		setTried(true);
		const draft = purchaseBody({ digits, what, when, kind }, new Date());
		if (!draft) return;
		const body = older ? { ...draft, ...purchaseTime(older, null) } : draft;
		add.mutate(body, {
			onSuccess: () => {
				settled();
				onDone();
			},
		});
	};

	return (
		<View style={styles.wrap}>
			<Field
				label={addCopy.amountLabel}
				placeholder={addCopy.amountPlaceholder}
				value={amountShown(digits)}
				onChangeText={(t) => setDigits(amountDigits(t))}
				keyboardType="number-pad"
				autoFocus
				maxLength={14}
				error={tried ? (amountError(digits) ?? undefined) : undefined}
				style={styles.amount}
			/>
			<Field
				label={addCopy.whatLabel}
				placeholder={addCopy.whatPlaceholder}
				value={what}
				onChangeText={setWhat}
				maxLength={MANUAL_PURCHASE_WHAT_MAX}
				autoCapitalize="sentences"
				returnKeyType="done"
				onSubmitEditing={submit}
				revealBelow={REVEAL_BELOW}
				error={tried ? (whatError(what) ?? undefined) : undefined}
			/>
			{older ? (
				<View style={styles.group}>
					<Text variant="label">{addCopy.whenLabel}</Text>
					<Text variant="body">{dayName(older, today)}</Text>
				</View>
			) : (
				<View style={styles.group}>
					<Text variant="label">{addCopy.whenLabel}</Text>
					<PillTabs
						options={WHEN_OPTIONS}
						value={when}
						onChange={(w) => {
							tap();
							setWhen(w);
						}}
						onDark
					/>
				</View>
			)}
			<View style={styles.group}>
				<Text variant="label">{addCopy.kindLabel}</Text>
				<View
					accessibilityRole="radiogroup"
					accessibilityLabel={contextCopy.section}
					style={styles.chips}
				>
					{CONTEXT_CHOICES.map((c) => (
						<Chip
							key={c.kind}
							role="radio"
							label={c.label}
							selected={kind === c.kind}
							onPress={() => {
								tap();
								// A second tap takes the answer back: it's optional.
								setKind(kind === c.kind ? null : c.kind);
							}}
						/>
					))}
				</View>
			</View>
			{add.isError ? (
				<Text variant="label" tone="danger">
					{addCopy.saveFailed}
				</Text>
			) : null}
			<Button label={addCopy.save} loading={add.isPending} onPress={submit} />
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: space.xl },
	group: { gap: space.sm },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	amount: {
		fontSize: type.figure.fontSize,
		fontWeight: type.figure.fontWeight,
		letterSpacing: type.figure.letterSpacing,
		fontVariant: type.figure.fontVariant,
	},
});
