import type { MoneyQuestion } from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import { Button, Card, Text } from "@/components/ui";
import { errorText } from "@/lib/connections-data";
import { formatMoney } from "@/lib/display";
import { tap } from "@/lib/haptics";
import { questionCopy, useAnswerQuestion } from "@/lib/money";
import { space } from "@/lib/theme";

type Props = { question: MoneyQuestion; onEnd?: () => void };

export function QuestionCard({ question, onEnd }: Props) {
	const answer = useAnswerQuestion();
	const send = (choice: "accept" | "fine" | "later") => {
		tap();
		answer.mutate({ id: question.id, answer: choice }, { onSuccess: onEnd });
	};
	return (
		<Card>
			<View style={styles.form}>
				<View style={styles.what}>
					<Text variant="title" numberOfLines={2}>
						{question.title}
					</Text>
					<Text variant="label" tone="muted">
						{`${question.names.join(", ")} · ${question.count} · ${formatMoney(question.total)}`}
					</Text>
					<Text variant="body">{question.question}</Text>
				</View>
				<View style={styles.what}>
					{question.offerLabel ? (
						<Button
							label={question.offerLabel}
							loading={answer.isPending}
							onPress={() => send("accept")}
						/>
					) : null}
					<Button
						label={questionCopy.fine}
						variant="secondary"
						disabled={answer.isPending}
						onPress={() => send("fine")}
					/>
					<Button
						label={questionCopy.later}
						variant="ghost"
						disabled={answer.isPending}
						onPress={() => send("later")}
					/>
				</View>
				{answer.isError ? (
					<Text variant="label" tone="danger">
						{errorText(answer.error, questionCopy.failed)}
					</Text>
				) : null}
			</View>
		</Card>
	);
}

const styles = StyleSheet.create({
	form: { gap: space.lg },
	what: { gap: space.sm },
});
