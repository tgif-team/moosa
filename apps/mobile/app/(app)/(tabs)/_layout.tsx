import { Tabs } from "expo-router";
import { TabBar } from "@/components/ui";
import { useReduceMotion } from "@/lib/motion";
import { colors } from "@/lib/theme";

const screenOptions = {
	headerShown: false,
	sceneStyle: { backgroundColor: colors.bg },
};

export default function TabsLayout() {
	const reduced = useReduceMotion();
	return (
		<Tabs
			screenOptions={{
				...screenOptions,
				animation: reduced ? "none" : "shift",
			}}
			tabBar={(props) => <TabBar {...props} />}
		>
			<Tabs.Screen name="index" options={{ title: "Today" }} />
			<Tabs.Screen name="goals" options={{ title: "Goals" }} />
			<Tabs.Screen name="patterns" options={{ title: "Patterns" }} />
		</Tabs>
	);
}
