import { useRouter } from "expo-router";
import { useState } from "react";
import { AuthFrame } from "@/components/onboarding/AuthFrame";
import { Button, Text, TextField } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

export default function Login() {
	const router = useRouter();
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	async function submit() {
		setError(null);
		setPending(true);
		try {
			const res = await authClient.signIn.email({ email, password });
			if (res.error) setError(res.error.message ?? "Login failed");
		} catch {
			setError("Login failed");
		} finally {
			setPending(false);
		}
	}

	return (
		<AuthFrame title="Welcome back">
			<TextField
				label="Email"
				value={email}
				onChangeText={setEmail}
				autoCapitalize="none"
				autoCorrect={false}
				keyboardType="email-address"
				autoComplete="email"
				textContentType="emailAddress"
			/>
			<TextField
				label="Password"
				value={password}
				onChangeText={setPassword}
				secureTextEntry
				autoComplete="current-password"
				textContentType="password"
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
