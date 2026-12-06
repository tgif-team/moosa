import {
	GROUP_NAME_MAX,
	type PaymentDetail,
	PURPOSE_NOTE_MAX,
} from "@moosa/shared";
import { useState } from "react";
import { StyleSheet } from "react-native";
import { Card, Section, Text } from "@/components/ui";
import { categoryLabel } from "@/lib/display";
import { teachCopy } from "@/lib/money";
import { useDoTap } from "@/lib/moosa-do";
import { purposeChanges } from "@/lib/payments";
import { space } from "@/lib/theme";
import { Actions, Choices, Words } from "./TeachParts";

const TITLE = "For this payment";

export function PaymentPurpose({
	transactionId,
	detail,
}: {
	transactionId: string;
	detail: PaymentDetail;
}) {
	const tap = useDoTap();
	const purpose = detail.purpose;
	const [picked, setPicked] = useState(purpose?.category ?? null);
	const [note, setNote] = useState(purpose?.note ?? "");
	const [group, setGroup] = useState(purpose?.group?.name ?? "");
	const changes = purposeChanges(
		{
			category: purpose?.category ?? null,
			note: purpose?.note ?? null,
			group: purpose?.group?.name ?? null,
		},
		{ category: picked, note, group },
	);
	const canDone = Object.keys(changes).length > 0 && tap.busy === null;
	const done = () => {
		if (!canDone) return;
		tap.run("done", {
			type: "payment_set",
			side: "out",
			id: transactionId,
			...changes,
		});
	};
	const clear = () =>
		tap.run("clear", {
			type: "payment_set",
			side: "out",
			id: transactionId,
			category: null,
			note: null,
			group: null,
		});

	return (
		<Section title={TITLE}>
			<Card style={styles.card}>
				{detail.suggested ? (
					<Text variant="label" tone="muted">
						{`${categoryLabel(detail.suggested.category)}? ${detail.suggested.why}`}
					</Text>
				) : null}
				<Choices
					label={TITLE}
					shown={detail.choices}
					picked={picked}
					onPick={setPicked}
					moreLabel={teachCopy.somethingElse}
				/>
				<Words
					label="In your words"
					placeholder="In your words"
					value={note}
					onChange={setNote}
					max={PURPOSE_NOTE_MAX}
					countLine={teachCopy.charsLeft}
					done={{
						label: teachCopy.done,
						onPress: done,
						enabled: canDone,
						saving: tap.busy === "done",
					}}
				/>
				<Words
					label="Trip or event"
					placeholder="Trip or event, e.g. Ski trip"
					value={group}
					onChange={setGroup}
					max={GROUP_NAME_MAX}
					countLine={teachCopy.charsLeft}
					done={{
						label: teachCopy.done,
						onPress: done,
						enabled: canDone,
						saving: tap.busy === "done",
					}}
				/>
				{tap.failed ? (
					<Text variant="label" tone="danger">
						{tap.failed}
					</Text>
				) : null}
				<Actions
					done={teachCopy.done}
					onDone={done}
					canDone={canDone}
					saving={tap.busy === "done"}
					later={purpose ? "Clear" : undefined}
					onLater={clear}
					laterBusy={tap.busy !== null}
				/>
			</Card>
		</Section>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.md },
});
