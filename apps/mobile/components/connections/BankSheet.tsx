import type { BankConnection } from "@moosa/shared";
import { useState } from "react";
import { Alert } from "react-native";
import { Group, GroupRow } from "@/components/ui";
import {
	bankAccountsLine,
	bankDetail,
	bankStatusLine,
	disconnectMessage,
	syncedLine,
} from "@/lib/connections";
import {
	errorText,
	LATER,
	useBankConnections,
	useBankDisconnect,
	useBankSync,
} from "@/lib/connections-data";
import { Sheet, SheetNote } from "./Sheet";

// TODO(#46): connecting a bank (bank picker, the bank's login, the return to
// moosa://bank) is built in onboarding under #46. Call that flow from
// "Connect a bank" and "Reconnect" once it lands.
const CONNECT_SOON =
	"Connecting a bank from the app is almost ready. You could try again after the next update.";

export function BankSheet() {
	const query = useBankConnections();
	const sync = useBankSync();
	const disconnect = useBankDisconnect();
	const [note, setNote] = useState<{ text: string; error: boolean } | null>(
		null,
	);
	const available = query.data?.available ?? false;
	const connections = query.data?.connections ?? [];
	const live = connections.some((c) => c.status === "active");

	function update(c: BankConnection) {
		setNote(null);
		sync.mutate(c.id, {
			onSuccess: (res) =>
				setNote({ text: syncedLine(res.imported), error: false }),
			onError: (e) => setNote({ text: errorText(e, LATER), error: true }),
		});
	}

	function confirmDisconnect(c: BankConnection) {
		Alert.alert(`Disconnect ${c.bank}?`, disconnectMessage(c.bank), [
			{ text: "Keep it", style: "cancel" },
			{
				text: "Disconnect",
				style: "destructive",
				onPress: () =>
					disconnect.mutate(c.id, {
						onError: (e) => setNote({ text: errorText(e, LATER), error: true }),
					}),
			},
		]);
	}

	return (
		<Sheet
			icon="building.columns"
			title="Bank"
			status={bankDetail(connections)}
			on={live}
			about="With your bank connected, new purchases come in by themselves. No files to export."
		>
			{connections.map((c) => {
				const expired = c.status === "expired";
				const accounts = bankAccountsLine(c);
				return (
					<Group key={c.id}>
						<GroupRow
							tile={{ name: "building.columns", on: !expired }}
							title={c.bank}
							detail={[accounts, bankStatusLine(c)].filter(Boolean).join("\n")}
						/>
						{available && !expired ? (
							<GroupRow
								icon="arrow.clockwise"
								title="Update now"
								onPress={() => update(c)}
								busy={sync.isPending && sync.variables === c.id}
							/>
						) : null}
						{available && expired ? (
							<GroupRow
								icon="link"
								title="Reconnect"
								onPress={() => setNote({ text: CONNECT_SOON, error: false })}
							/>
						) : null}
						<GroupRow
							icon="xmark.circle"
							title="Disconnect"
							accessibilityLabel={`Disconnect ${c.bank}`}
							onPress={() => confirmDisconnect(c)}
							busy={disconnect.isPending && disconnect.variables === c.id}
						/>
					</Group>
				);
			})}
			{connections.length === 0 && available ? (
				<Group>
					<GroupRow
						icon="plus"
						title="Connect a bank"
						onPress={() => setNote({ text: CONNECT_SOON, error: false })}
					/>
				</Group>
			) : null}
			<SheetNote text={note?.text ?? null} error={note?.error} />
		</Sheet>
	);
}
