import { Alert } from "react-native";
import { Group, GroupRow } from "@/components/ui";
import { useRequestDeletion } from "@/lib/account-deletion";
import { authClient } from "@/lib/auth-client";
import { errorText, LATER } from "@/lib/connections-data";
import {
	deleteAccountCopy as copy,
	requestedAlert,
} from "@/lib/delete-account-copy";

// "Delete my data" (#120), the last group in Settings. A native alert asks
// first, with the red destructive button iOS gives it (the design keeps its
// own red for form errors). The server ends the bank sessions and every
// sign-in; signing out here clears the phone, which lands on Welcome. The
// account itself goes after 7 days, unless the user signs in and keeps it.
export function DeleteDataGroup() {
	const request = useRequestDeletion();

	function confirm() {
		Alert.alert(copy.confirmTitle, copy.confirmMessage, [
			{ text: copy.cancel, style: "cancel" },
			{
				text: copy.confirm,
				style: "destructive",
				onPress: () =>
					request.mutate(undefined, {
						onSuccess: async (result) => {
							await authClient.signOut().catch(() => {});
							const { title, message } = requestedAlert(result);
							Alert.alert(title, message);
						},
						onError: (e) => Alert.alert(copy.failedTitle, errorText(e, LATER)),
					}),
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
				busy={request.isPending}
			/>
		</Group>
	);
}
