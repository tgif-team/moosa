import { useLocalSearchParams, useRouter } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import type { TextInput } from "react-native";
import { AuthFrame } from "@/components/onboarding/AuthFrame";
import { Field } from "@/components/onboarding/Field";
import { Button, Text } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { registerCopy } from "@/lib/onboarding/pending";

export default function Register() {
	const router = useRouter();
	// From the goal words, sign-up is framed as saving that goal.
	const copy = registerCopy(useLocalSearchParams<{ from?: string }>().from);
	const emailRef = useRef<ComponentRef<typeof TextInput>>(null);
	const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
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
			if (res.error)
				setError(
					res.error.message ??
						"Moosa couldn't create your account. Check your details and try again.",
				);
		} catch {
			setError(
				"Moosa couldn't create your account. Check your details and try again.",
			);
		} finally {
			setPending(false);
		}
	}

	return (
		<AuthFrame title={copy.title} subtitle={copy.subtitle}>
			<Field
				label="Name"
				value={name}
				onChangeText={setName}
				autoComplete="name"
				textContentType="name"
				returnKeyType="next"
				onSubmitEditing={() => emailRef.current?.focus()}
				submitBehavior="submit"
			/>
			<Field
				inputRef={emailRef}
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
				label="Password (at least 8 characters)"
				value={password}
				onChangeText={setPassword}
				secureTextEntry
				autoComplete="new-password"
				// Not "newPassword": without associated domains iOS can't offer a
				// strong password, and the field then drops its secure entry and
				// shows the password as plain text (seen in the simulator).
				textContentType="password"
				returnKeyType="go"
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
