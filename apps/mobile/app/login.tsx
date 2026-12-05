import { useRouter } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import type { TextInput } from "react-native";
import { AuthFrame } from "@/components/onboarding/AuthFrame";
import { Field } from "@/components/onboarding/Field";
import { Button, Text } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

export default function Login() {
	const router = useRouter();
	const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	async function submit() {
		setError(null);
		setPending(true);
		try {
			const res = await authClient.signIn.email({ email, password });
			if (res.error)
				setError(
					res.error.message ??
						"Moosa couldn't log you in. Check your details and try again.",
				);
		} catch {
			setError("Moosa couldn't log you in. Check your details and try again.");
		} finally {
			setPending(false);
		}
	}

	return (
		<AuthFrame title="Welcome back">
			<Field
				label="Email"
				value={email}
				onChangeText={setEmail}
				autoCapitalize="none"
				autoCorrect={false}
				keyboardType="email-address"
				autoComplete="email"
				textContentType="emailAddress"
				returnKeyType="next"
				onSubmitEditing={() => passwordRef.current?.focus()}
				submitBehavior="submit"
			/>
			<Field
				inputRef={passwordRef}
				label="Password"
				value={password}
				onChangeText={setPassword}
				secureTextEntry
				autoComplete="current-password"
				textContentType="password"
				returnKeyType="go"
				onSubmitEditing={submit}
			/>
			{error ? (
				<Text variant="body" tone="danger" accessibilityLiveRegion="polite">
					{error}
				</Text>
			) : null}
			<Button label="Log in" onPress={submit} loading={pending} />
			<Button
				variant="ghost"
				label="New here? Create an account"
				onPress={() => router.replace("/register")}
			/>
		</AuthFrame>
	);
}
