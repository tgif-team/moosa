import { type Href, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { Loading } from "@/components/ui";
import { authReturnFromParams } from "@/lib/onboarding/bank";
import { bankConsent } from "@/lib/onboarding/bank-consent";
import { deliverReturn } from "@/lib/onboarding/bank-return";
import { base, space } from "@/lib/theme";

// moosa://bank (exp://…/--/bank in Expo Go): the bank login's way back when
// the OS opens the link in the app instead of the login window catching it.
// It hands code, state or error to the purchases step, which finishes the
// login exactly as it does after the login window, then shows the result.
export default function BankReturn() {
	const router = useRouter();
	const params = useLocalSearchParams<{
		code?: string;
		state?: string;
		error?: string;
	}>();
	const { code, state, error } = params;

	useEffect(() => {
		const r = authReturnFromParams({ code, state, error });
		if (r) deliverReturn(r);
		// Back to the step: under this screen if the app was open, else fresh.
		if (router.canGoBack()) router.back();
		else router.replace("/onboarding/purchases" as Href);
	}, [code, state, error, router]);

	return (
		<View style={[base.screen, styles.center]}>
			<Loading label={bankConsent.connecting} delay={300} quiet />
		</View>
	);
}

const styles = StyleSheet.create({
	center: { justifyContent: "center", paddingHorizontal: space.xxl },
});
