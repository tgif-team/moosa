import {
	type ComponentRef,
	type ReactElement,
	type ReactNode,
	type RefObject,
	useEffect,
	useMemo,
	useRef,
} from "react";
import {
	Animated,
	FlatList,
	type ListRenderItem,
	RefreshControl,
	StyleSheet,
	View,
} from "react-native";
import { useReduceMotion } from "@/lib/motion";
import { base, colors, space } from "@/lib/theme";
import { HeroScroll } from "./Hero";

type ViewToken<T> = { item: T; index?: number | null; isViewable: boolean };

// Animated so the hero's glows can follow the scroll on the native side.
const AnimatedList = Animated.createAnimatedComponent(
	FlatList,
) as unknown as typeof FlatList;

// `Screen` for a long list (#267): the same night hero, light page and dock
// padding, but the body is a virtualised list, so a year of transactions
// scrolls as smoothly as a week. Rows can stick under the top edge (a
// feed's month tabs) and more can load as the end comes near.
export function ListScreen<T>({
	hero,
	header,
	data,
	renderItem,
	keyExtractor,
	stickyIndices,
	onEndReached,
	footer,
	refresh,
	listRef,
	onViewable,
}: {
	hero: ReactNode;
	/** Between the hero and the list: cards that scroll away with the hero. */
	header?: ReactNode;
	data: T[];
	renderItem: ListRenderItem<T>;
	keyExtractor: (item: T, index: number) => string;
	/** Indices in `data` that stick to the top while their part scrolls. */
	stickyIndices?: number[];
	onEndReached?: () => void;
	footer?: ReactElement | null;
	refresh?: { refreshing: boolean; onRefresh: () => void };
	listRef?: RefObject<ComponentRef<typeof FlatList<T>> | null>;
	onViewable?: (items: ViewToken<T>[]) => void;
}) {
	const scrollY = useRef(new Animated.Value(0)).current;
	const reduced = useReduceMotion();
	const onScroll = useMemo(
		() =>
			Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
				useNativeDriver: true,
			}),
		[scrollY],
	);
	useEffect(() => {
		if (reduced) scrollY.setValue(0);
	}, [reduced, scrollY]);
	// The list's header holds the hero and the cards; a sticky index counts
	// from the data, so the header is index 0 in FlatList's terms.
	const sticky = stickyIndices?.map((i) => i + 1);
	const viewable = useRef(onViewable);
	viewable.current = onViewable;
	const onViewableItemsChanged = useRef(
		({ viewableItems }: { viewableItems: { item: unknown }[] }) =>
			viewable.current?.(viewableItems as ViewToken<T>[]),
	).current;

	return (
		<AnimatedList
			ref={listRef as never}
			style={base.screen}
			data={data}
			renderItem={renderItem}
			keyExtractor={keyExtractor}
			stickyHeaderIndices={sticky}
			onEndReached={onEndReached}
			onEndReachedThreshold={1.5}
			onScroll={reduced ? undefined : (onScroll as never)}
			scrollEventThrottle={16}
			onViewableItemsChanged={onViewableItemsChanged}
			viewabilityConfig={VIEWABILITY}
			initialNumToRender={24}
			windowSize={11}
			contentContainerStyle={styles.content}
			ListHeaderComponent={
				<View>
					<View style={styles.overscroll} />
					<HeroScroll.Provider value={scrollY}>{hero}</HeroScroll.Provider>
					{header ? <View style={styles.header}>{header}</View> : null}
				</View>
			}
			ListFooterComponent={footer ?? undefined}
			refreshControl={
				refresh ? (
					<RefreshControl
						refreshing={refresh.refreshing}
						onRefresh={refresh.onRefresh}
						tintColor={colors.onDark}
					/>
				) : undefined
			}
		/>
	);
}

const VIEWABILITY = { itemVisiblePercentThreshold: 10, minimumViewTime: 80 };

const styles = StyleSheet.create({
	content: { paddingBottom: space.lg },
	overscroll: {
		position: "absolute",
		top: -1000,
		left: 0,
		right: 0,
		height: 1000,
		backgroundColor: colors.ink,
	},
	header: {
		paddingHorizontal: space.screen,
		paddingTop: space.md,
		gap: space.rowGap,
	},
});
