import { useLocalSearchParams } from "expo-router";
import { BeforeYouGoDetails } from "@/components/onboarding/BankPicker";
import { GlassSheet, Text } from "@/components/ui";
import { bankConsent } from "@/lib/onboarding/bank-consent";

// "What Moosa reads" (#46): the consent wording of "Before you go", in a glass
// pop-up over the purchases step, which stays as it was behind it. The step
// passes the AI choice ("true", "false", or none yet) and whether the picked
// bank is the sandbox bank. Registered as a transparent modal in _layout.
export default function BankInfo() {
	const params = useLocalSearchParams<{ ai?: string; sandbox?: string }>();
	const ai = params.ai === "false" ? false : params.ai === "true" ? true : null;
	return (
		<GlassSheet
			header={
				<Text variant="title" accessibilityRole="header">
					{bankConsent.detailsLink}
				</Text>
			}
		>
			<BeforeYouGoDetails ai={ai} sandbox={params.sandbox === "true"} />
		</GlassSheet>
	);
}
