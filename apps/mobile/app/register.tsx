import { useRouter } from "expo-router";
import { useState } from "react";
import { AuthFrame } from "@/components/onboarding/AuthFrame";
import { Button, Text, TextField } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

export default function Register() {
	const router = useRouter();
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	async function submit() {
		if (password.length < 8) {
			setError("Password must be at least 8 characters");
			return;
		}
		setError(null);
		setPending(true);
		try {
			const res = await authClient.signUp.email({ name, email, password });
			if (res.error) setError(res.error.message ?? "Registration failed");
		} catch {
			setError("Registration failed");
		} finally {
			setPending(false);
		}
	}

	return (
		<AuthFrame
			title="Create your account"
			subtitle="So your goals and answers are saved to your account."
		>
			<TextField
				label="Name"
				value={name}
				onChangeText={setName}
				autoComplete="name"
				textContentType="name"
			/>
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
				label="Password (at least 8 characters)"
				value={password}
				onChangeText={setPassword}
				secureTextEntry
				autoComplete="new-password"
				textContentType="newPassword"
				onSubmitEditing={submit}
			/>
			{error ? (
				<Text variant="body" tone="danger" accessibilityLiveRegion="polite">
					{error}
				</Text>
			) : null}
			<Button label="Create account" onPress={submit} loading={pending} />
			<Button
				variant="ghost"
				label="I already have an account"
				onPress={() => router.replace("/login")}
			/>
		</AuthFrame>
	);
}
