import { Link } from "expo-router";
import { useState } from "react";
import {
	KeyboardAvoidingView,
	Platform,
	Pressable,
	Text,
	TextInput,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { authClient } from "@/lib/auth-client";
import { styles } from "@/lib/styles";

export default function Login() {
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
		<SafeAreaView style={styles.flex}>
			<KeyboardAvoidingView
				style={styles.container}
				behavior={Platform.OS === "ios" ? "padding" : undefined}
			>
				<TextInput
					style={styles.input}
					accessibilityLabel="Email"
					placeholder="Email"
					value={email}
					onChangeText={setEmail}
					autoCapitalize="none"
					autoCorrect={false}
					keyboardType="email-address"
					autoComplete="email"
					textContentType="emailAddress"
				/>
				<TextInput
					style={styles.input}
					accessibilityLabel="Password"
					placeholder="Password"
					value={password}
					onChangeText={setPassword}
					secureTextEntry
					autoComplete="current-password"
				/>
				{error ? <Text style={styles.error}>{error}</Text> : null}
				<Pressable
					accessibilityRole="button"
					style={[styles.button, pending && styles.disabled]}
					onPress={submit}
					disabled={pending}
				>
					<Text style={styles.buttonText}>
						{pending ? "Logging in..." : "Log in"}
					</Text>
				</Pressable>
				<Link href="/register" asChild>
					<Text style={styles.text}>Register</Text>
				</Link>
			</KeyboardAvoidingView>
		</SafeAreaView>
	);
}
