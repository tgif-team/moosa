import { type Direction, directionSchema } from "@moosa/shared";
import { useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";
import { TeachForm } from "@/components/money/TeachCard";
import { ErrorState, GlassSheet, Loading } from "@/components/ui";
import { teachCopy, useCounterpartyOf, useTeach } from "@/lib/money";

/**
 * A "what was this?" card on its own (#235): opened from a row on Today
 * (money in, a purchase Moosa can't place) to answer or change the answer.
 * Params: `key` and `direction`, or `transactionId` for a bank purchase.
 */
export default function Teach() {
	const params = useLocalSearchParams<{
		key?: string;
		direction?: string;
		transactionId?: string;
	}>();
	const of = useCounterpartyOf(params.key ? undefined : params.transactionId)
		.data?.counterparty;
	const key = params.key ?? of?.key;
	const direction: Direction =
		directionSchema.safeParse(params.direction).data ?? of?.direction ?? "out";
	const query = useTeach(key, direction);
	const ask = query.data;
	return (
		<GlassSheet>
			{(close) => (
				<View style={styles.body}>
					{ask ? (
						<TeachForm
							ask={ask}
							canLater={ask.saved === null}
							onEnd={() => close()}
						/>
					) : query.isError ? (
						<ErrorState
							message={teachCopy.loadFailed}
							onRetry={() => query.refetch()}
							retrying={query.isFetching}
						/>
					) : (
						<Loading />
					)}
				</View>
			)}
		</GlassSheet>
	);
}

const styles = StyleSheet.create({ body: { minHeight: 200 } });
