import { useMutation } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { Alert } from "react-native";
import { Group, GroupRow } from "@/components/ui";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { errorText, LATER } from "@/lib/connections-data";
import {
	deleteAccountCopy as copy,
	deletedMessage,
} from "@/lib/delete-account-copy";

// "Delete my data" (#120), the last group in Settings. A native alert asks
// first, with the red destructive button iOS gives it (the design keeps its
// own red for form errors). On success the server has already ended the
// session; signing out here clears it from the phone, which lands on Welcome.
export function DeleteDataGroup() {
	const remove = useMutation({
		mutationFn: () => parseResponse(api.api.account.$delete()),
		onSuccess: async (result) => {
			await authClient.signOut().catch(() => {});
			Alert.alert(copy.doneTitle, deletedMessage(result));
		},
		onError: (e) => Alert.alert(copy.failedTitle, errorText(e, LATER)),
	});

	function confirm() {
		Alert.alert(copy.confirmTitle, copy.confirmMessage, [
			{ text: copy.cancel, style: "cancel" },
			{
				text: copy.confirm,
				style: "destructive",
				onPress: () => remove.mutate(),
			},
		]);
	}

	return (
		<Group>
			<GroupRow
				icon="trash"
				title={copy.row}
				detail={copy.rowDetail}
				onPress={confirm}
				busy={remove.isPending}
			/>
		</Group>
	);
}
