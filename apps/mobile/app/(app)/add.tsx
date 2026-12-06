import { CHECKIN_FEEL_LABELS } from "@moosa/shared";
import { useState } from "react";
import { StyleSheet } from "react-native";
import Animated from "react-native-reanimated";
import { DayCheckIn } from "@/components/add/DayCheckIn";
import { PurchaseForm } from "@/components/add/PurchaseForm";
import { StepHeader } from "@/components/add/StepHeader";
import { SheetNote } from "@/components/connections/Sheet";
import { GlassSheet, Group, GroupRow, Loading } from "@/components/ui";
import { addCopy } from "@/lib/add";
import { useCheckin } from "@/lib/checkin";
import { localDate } from "@/lib/display";
import { openMoosa } from "@/lib/moosa-context";
import { fadeIn } from "@/lib/motion";
import { space } from "@/lib/theme";

type Step = "menu" | "purchase" | "day";

// One place to add anything (#236), from the "+" in every tab's header:
// a purchase the bank didn't send, how today is going, or anything else,
// which goes to Moosa. The three choices first; the one you pick takes
// the sheet's place, with a way back.
export default function AddScreen() {
	const [step, setStep] = useState<Step>("menu");
	// The day the check-in is about, fixed while the sheet is open.
	const [today] = useState(() => localDate(new Date()));
	const checkin = useCheckin(today);
	const saved = checkin.data?.checkin ?? null;
	const back = () => setStep("menu");

	const header =
		step === "purchase" ? (
			<StepHeader title={addCopy.purchase} onBack={back} />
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
						<PurchaseForm onDone={() => close()} />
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
