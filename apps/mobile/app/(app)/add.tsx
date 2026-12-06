import { CHECKIN_FEEL_LABELS } from "@moosa/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet } from "react-native";
import Animated from "react-native-reanimated";
import { DayCheckIn } from "@/components/add/DayCheckIn";
import { PurchaseForm } from "@/components/add/PurchaseForm";
import { StepHeader } from "@/components/add/StepHeader";
import { SheetNote } from "@/components/connections/Sheet";
import { EventForm } from "@/components/days/EventForm";
import { TripForm } from "@/components/trips/TripForm";
import { GlassSheet, Group, GroupRow, Loading } from "@/components/ui";
import { addCopy } from "@/lib/add";
import { useCheckin } from "@/lib/checkin";
import { localDate } from "@/lib/display";
import { openMoosa } from "@/lib/moosa-context";
import { fadeIn } from "@/lib/motion";
import { space } from "@/lib/theme";
import { tripCopy } from "@/lib/trips-copy";

type Step = "menu" | "purchase" | "day" | "event" | "trip";

const STEPS: readonly Step[] = ["menu", "purchase", "day", "event", "trip"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// One place to add anything (#236), from the "+" in every tab's header:
// a purchase the bank didn't send, an event (one Moosa didn't see, or one
// you are planning, #268), how today is going, or anything else, which goes
// to Moosa. The choices first; the one you pick takes the sheet's place,
// with a way back. Your days opens it on a day (`date`) and a step.
export default function AddScreen() {
	const params = useLocalSearchParams<{ date?: string; step?: string }>();
	const router = useRouter();
	const day = params.date && DATE.test(params.date) ? params.date : null;
	const [step, setStep] = useState<Step>(() =>
		STEPS.includes(params.step as Step) ? (params.step as Step) : "menu",
	);
	// The day the check-in is about, fixed while the sheet is open.
	const [today] = useState(() => localDate(new Date()));
	const checkin = useCheckin(today);
	const saved = checkin.data?.checkin ?? null;
	const back = () => setStep("menu");

	const header =
		step === "purchase" ? (
			<StepHeader title={addCopy.purchase} onBack={back} />
		) : step === "event" ? (
			<StepHeader title={addCopy.event} onBack={back} />
		) : step === "trip" ? (
			<StepHeader title={tripCopy.add} onBack={back} />
		) : step === "day" ? (
			<StepHeader title={addCopy.dayTitle} onBack={back} />
		) : (
			<StepHeader title={addCopy.title} />
		);

	return (
		<GlassSheet header={header}>
			{(close) => (
				<Animated.View key={step} entering={fadeIn} style={styles.body}>
					{step === "menu" ? (
						<Group>
							<GroupRow
								tile={{ name: "banknote" }}
								title={addCopy.purchase}
								detail={addCopy.purchaseDetail}
								onPress={() => setStep("purchase")}
								chevron
							/>
							<GroupRow
								tile={{ name: "calendar" }}
								title={addCopy.event}
								detail={addCopy.eventDetail}
								onPress={() => setStep("event")}
								chevron
							/>
							<GroupRow
								tile={{ name: "suitcase" }}
								title={tripCopy.add}
								detail={tripCopy.addDetail}
								onPress={() => setStep("trip")}
								chevron
							/>
							<GroupRow
								tile={{ name: "sun.max" }}
								title={addCopy.day}
								detail={
									saved
										? addCopy.dayDetailSaved(
												CHECKIN_FEEL_LABELS[saved.feel].toLowerCase(),
											)
										: addCopy.dayDetail
								}
								onPress={() => setStep("day")}
								chevron
							/>
							<GroupRow
								tile={{ name: "bubble.left" }}
								title={addCopy.moosa}
								detail={addCopy.moosaDetail}
								// Moosa opens on the screen behind, not under this glass.
								onPress={() => close(() => openMoosa(null))}
								chevron
							/>
						</Group>
					) : step === "purchase" ? (
						<PurchaseForm date={day} onDone={() => close()} />
					) : step === "event" ? (
						<EventForm date={day} onDone={() => close()} />
					) : step === "trip" ? (
						<TripForm
							onDone={(id) =>
								close(() =>
									router.push({ pathname: "/trip/[id]", params: { id } }),
								)
							}
						/>
					) : checkin.data ? (
						<DayCheckIn date={today} saved={saved} onDone={() => close()} />
					) : checkin.isError ? (
						<SheetNote text={addCopy.dayLoadFailed} error />
					) : (
						<Loading delay={400} />
					)}
				</Animated.View>
			)}
		</GlassSheet>
	);
}

const styles = StyleSheet.create({
	body: { gap: space.lg },
});
