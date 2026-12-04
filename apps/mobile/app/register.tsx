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

export default function Register() {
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
		<SafeAreaView style={styles.flex}>
			<KeyboardAvoidingView
				style={styles.container}
				behavior={Platform.OS === "ios" ? "padding" : undefined}
			>
				<TextInput
					style={styles.input}
					accessibilityLabel="Name"
					placeholder="Name"
					value={name}
					onChangeText={setName}
					autoComplete="name"
				/>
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
					autoComplete="new-password"
				/>
				{error ? <Text style={styles.error}>{error}</Text> : null}
				<Pressable
					accessibilityRole="button"
					style={[styles.button, pending && styles.disabled]}
					onPress={submit}
					disabled={pending}
				>
					<Text style={styles.buttonText}>
						{pending ? "Creating account..." : "Register"}
					</Text>
				</Pressable>
				<Link href="/login" asChild>
					<Text style={styles.text}>Log in</Text>
				</Link>
			</KeyboardAvoidingView>
		</SafeAreaView>
	);
}
