import { useRoom } from "@dotwire/react";
import { LOBBY_ROOM_ID } from "@moosa/shared";
import { Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { authClient } from "@/lib/auth-client";
import { styles } from "@/lib/styles";

export default function Home() {
	const { data: session } = authClient.useSession();
	const { status } = useRoom(LOBBY_ROOM_ID, { history: 0 });

	return (
		<SafeAreaView style={styles.flex}>
			<View style={styles.container}>
				<Text style={styles.text}>Signed in as {session?.user.name}</Text>
				<Text style={styles.text}>Realtime: {status}</Text>
				<Pressable
					accessibilityRole="button"
					style={styles.button}
					onPress={() => authClient.signOut().catch(() => {})}
				>
					<Text style={styles.buttonText}>Sign out</Text>
				</Pressable>
			</View>
		</SafeAreaView>
	);
}
