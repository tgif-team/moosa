import {
	type ComponentRef,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	Animated,
	RefreshControl,
	type ScrollView,
	StyleSheet,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { tap } from "@/lib/haptics";
import { useReduceMotion } from "@/lib/motion";
import { base, colors, space } from "@/lib/theme";
import { HeroScroll } from "./Hero";
import { Dock } from "./MoosaButton";
import { useStatusBarStyle } from "./statusBar";

export type ScreenProps = {
	hero?: ReactNode;
	children: ReactNode;
	scroll?: boolean;
	/** On a tab: the tab bar's dock sits under the page. Off for a screen
	 * opened from a tab, which gets its own dock with the Moosa button. */
	tabBar?: boolean;
	/** Off: no Moosa dock on an opened screen (demo controls). */
	dock?: boolean;
	/**
	 * Pull to refresh. Only applies when the screen scrolls. Best as the
	 * refetch itself (a function returning its promise): the spinner then
	 * shows from the pull until the promise settles. The older
	 * `{ refreshing, onRefresh }` shape still works.
	 */
	refresh?: Refresh;
	/** The page has a text field: it scrolls clear of the keyboard (iOS). */
	keyboard?: boolean;
	/** The scroll view, for a screen that sends itself back to the top. */
	scrollRef?: RefObject<ComponentRef<typeof ScrollView> | null>;
};

type Refresh =
	| (() => Promise<unknown>)
	| { refreshing: boolean; onRefresh: () => void };

// Long enough to be seen as an answer to the pull, short of feeling slow.
const SPIN_AT_LEAST = 450;
// A refetch that never settles still lets go of the spinner.
const SPIN_AT_MOST = 8000;

/**
 * The pull's spinner (#266). It belongs to the pull only: it starts on the
 * pull with a light haptic, stays at least SPIN_AT_LEAST so a fast refetch
 * still reads as one, and ends when the refetch settles. A background
 * refetch never shows it.
 */
function usePull(refresh: Refresh | undefined) {
	const [spinning, setSpinning] = useState(false);
	const started = useRef(0);
	const waiting = useRef<"idle" | "pulled" | "loading">("idle");
	const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
	const stop = useCallback(() => {
		if (waiting.current === "idle") return;
		waiting.current = "idle";
		const left = Math.max(0, SPIN_AT_LEAST - (Date.now() - started.current));
		timers.current.push(setTimeout(() => setSpinning(false), left));
	}, []);
	useEffect(() => () => timers.current.forEach(clearTimeout), []);
	// The older shape: done once the screen's own flag has come and gone.
	const flag = typeof refresh === "object" ? refresh.refreshing : false;
	useEffect(() => {
		if (flag && waiting.current === "pulled") waiting.current = "loading";
		else if (!flag && waiting.current === "loading") stop();
	}, [flag, stop]);
	const onRefresh = useCallback(() => {
		if (!refresh) return;
		tap();
		started.current = Date.now();
		waiting.current = "pulled";
		setSpinning(true);
		timers.current.push(setTimeout(stop, SPIN_AT_MOST));
		if (typeof refresh === "function") {
			refresh().finally(stop);
		} else {
			refresh.onRefresh();
			// A screen whose flag never turns on (nothing to fetch) still ends.
			timers.current.push(
				setTimeout(() => {
					if (waiting.current === "pulled") stop();
				}, 1500),
			);
		}
	}, [refresh, stop]);
	return { spinning, onRefresh };
}

export function Screen({
	hero,
	children,
	scroll = true,
	tabBar = true,
	dock = true,
	refresh,
	keyboard = false,
	scrollRef,
}: ScreenProps) {
	const insets = useSafeAreaInsets();
	const hasHero = hero !== undefined && hero !== null;
	// Light text over the hero, dark on a screen without one.
	useStatusBarStyle(hasHero ? "light" : "dark");
	// The hero's glows slide as the page scrolls. The offset goes from the
	// scroll view to the glows on the native side: React never hears about it.
	const scrollY = useRef(
		new Animated.Value(0, { useNativeDriver: true }),
	).current;
	const reduced = useReduceMotion();
	const follow = hasHero && scroll && !reduced;
	const onScroll = useMemo(
		() =>
			Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
				useNativeDriver: true,
			}),
		[scrollY],
	);
	useEffect(() => {
		// With Reduce Motion on, the glows go back to rest and stay there.
		if (!follow) scrollY.setValue(0);
	}, [follow, scrollY]);
	// The tab bar and the Moosa dock sit under the page, not over it, so the
	// page only keeps a little air above them.
	const docked = tabBar || dock;
	const paddingBottom = docked ? space.lg : insets.bottom + space.lg;
	const paddingTop = hasHero ? 0 : insets.top;
	const body = (
		<View style={[styles.body, !scroll && styles.fill]}>{children}</View>
	);

	const pull = usePull(refresh);
	const ownDock = !tabBar && dock ? <Dock /> : null;
	if (!scroll) {
		return (
			<View style={base.screen}>
				<View style={[styles.fill, { paddingTop, paddingBottom }]}>
					{hero}
					{body}
				</View>
				{ownDock}
			</View>
		);
	}
	const page = (
		<Animated.ScrollView
			ref={scrollRef}
			// With a hero the scroll view is see-through, so the ink behind it
			// fills a pull and the spinner draws over it. The spinner sits
			// behind the page's content: ink drawn inside the content (as it
			// was) hid it completely (#266).
			style={hasHero ? styles.clear : base.screen}
			onScroll={follow ? onScroll : undefined}
			scrollEventThrottle={16}
			automaticallyAdjustKeyboardInsets={keyboard}
			keyboardShouldPersistTaps={keyboard ? "handled" : undefined}
			keyboardDismissMode={keyboard ? "interactive" : undefined}
			contentContainerStyle={[
				{ paddingTop, paddingBottom },
				hasHero && styles.page,
			]}
			refreshControl={
				refresh ? (
					<RefreshControl
						refreshing={pull.spinning}
						onRefresh={pull.onRefresh}
						// White on the ink above a hero, muted on the page otherwise.
						tintColor={hasHero ? colors.onDark : colors.textMuted}
						// Clear of the status bar and the Dynamic Island.
						progressViewOffset={hasHero ? insets.top : undefined}
						accessibilityLabel="Pull to refresh"
					/>
				) : undefined
			}
		>
			{hasHero ? (
				<HeroScroll.Provider value={scrollY}>{hero}</HeroScroll.Provider>
			) : null}
			{body}
		</Animated.ScrollView>
	);
	if (hasHero)
		return (
			<View style={base.screen}>
				<View style={styles.backdrop} />
				{page}
				{ownDock}
			</View>
		);
	if (!ownDock) return page;
	return (
		<View style={base.screen}>
			{page}
			{ownDock}
		</View>
	);
}

const styles = StyleSheet.create({
	// Ink behind the top half of a screen with a hero: what a pull uncovers
	// above the hero, so white status-bar text and the spinner sit on ink.
	// The page itself is opaque, so the ink never shows anywhere else.
	backdrop: {
		position: "absolute",
		top: 0,
		left: 0,
		right: 0,
		height: "50%",
		backgroundColor: colors.ink,
	},
	clear: { flex: 1, backgroundColor: "transparent" },
	page: { flexGrow: 1, backgroundColor: colors.bg },
	fill: { flex: 1 },
	body: {
		paddingHorizontal: space.screen,
		paddingTop: space.md,
		gap: space.rowGap,
	},
});
