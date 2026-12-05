import { Tabs } from "expo-router";
import { TabBar } from "@/components/ui";
import { colors } from "@/lib/theme";

const screenOptions = {
	headerShown: false,
	sceneStyle: { backgroundColor: colors.bg },
};

export default function TabsLayout() {
	return (
		<Tabs
			screenOptions={screenOptions}
			tabBar={(props) => <TabBar {...props} />}
		>
			<Tabs.Screen name="index" options={{ title: "Today" }} />
			<Tabs.Screen name="goals" options={{ title: "Goals" }} />
			<Tabs.Screen name="patterns" options={{ title: "Patterns" }} />
		</Tabs>
	);
}
