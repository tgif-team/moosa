import type { KnowsLine, NoticedHabitAnswer } from "@moosa/shared";
import { useRouter } from "expo-router";
import { Alert } from "react-native";
import { KnowsLineRow } from "@/components/knows/KnowsLineRow";
import { HabitCard } from "@/components/onboarding/HabitCard";
import {
	Empty,
	ErrorState,
	GlassSheet,
	Group,
	GroupRow,
	Loading,
	Section,
	Text,
} from "@/components/ui";
import { KNOWS_LINKS, knowsSections } from "@/lib/knows";
import { useAnswerNoticed, useKnows, useTakeBack } from "@/lib/knows-data";

export default function Knows() {
	const router = useRouter();
	const knows = useKnows();
	const takeBack = useTakeBack();
	const answer = useAnswerNoticed();
	const data = knows.data;

	const confirmTakeBack = (remove: NonNullable<KnowsLine["remove"]>) => {
		if (remove.type === "pattern" || remove.type === "person") {
			takeBack.mutate(remove);
			return;
		}
		Alert.alert(
			"Stop using this?",
			"Moosa will stop using this and won't suggest it again.",
			[
				{ text: "Cancel", style: "cancel" },
				{ text: "That's not me", onPress: () => takeBack.mutate(remove) },
			],
		);
	};

	// "Not quite" cannot be taken back, so it asks first, as taking back a
	// confirmed habit does. "Yes" can be undone from its line, so it does not.
	const answerNoticed = (id: string, a: NoticedHabitAnswer) => {
		if (a === "yes") {
			answer.mutate({ id, answer: a });
			return;
		}
		Alert.alert("Not quite?", "Moosa won't suggest this again.", [
			{ text: "Cancel", style: "cancel" },
			{ text: "Not quite", onPress: () => answer.mutate({ id, answer: a }) },
		]);
	};

	return (
		<GlassSheet variant="full" title="What Moosa knows about you">
			<Text variant="body" tone="onDarkMuted">
				Each line says where it came from.
			</Text>
			{knows.isError && !data ? (
				<ErrorState
					message="Moosa couldn't load this. Check your connection and try again."
					onRetry={() => knows.refetch()}
					retrying={knows.isFetching}
				/>
			) : !data ? (
				<Loading delay={400} />
			) : (
				<>
					{data.asking.length > 0 ? (
						<Section title="New: is this you?">
							{data.asking.map((habit) => (
								<HabitCard
									key={habit.id}
									habit={habit}
									onAnswer={(a) => answerNoticed(habit.id, a)}
								/>
							))}
						</Section>
					) : null}
					{knowsSections(data).map((section) => (
						<Section key={section.title} title={section.title}>
							<Group>
								{section.lines.flatMap((line) => {
									const link =
										line.link && line.link !== "group"
											? KNOWS_LINKS[line.link]
											: null;
									return [
										<KnowsLineRow
											key={line.id}
											line={line}
											onTakeBack={confirmTakeBack}
										/>,
										...(link
											? [
													<GroupRow
														key={`${line.id}-link`}
														title={link.title}
														chevron
														onPress={() => router.push(link.href)}
													/>,
												]
											: []),
									];
								})}
							</Group>
						</Section>
					))}
					{data.lines.length === 0 && data.asking.length === 0 ? (
						<Empty title="Moosa is still learning you. Come back after a few days of purchases." />
					) : null}
				</>
			)}
		</GlassSheet>
	);
}
