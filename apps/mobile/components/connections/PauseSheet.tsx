import { Group, GroupRow } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { lastPauseLine, pauseDetail, pauseHowTo } from "@/lib/connections";
import { LATER, useMoosPause } from "@/lib/connections-data";
import { Sheet, SheetNote } from "./Sheet";

const ABOUT =
	"The Chrome extension that gives you a moment to think at checkout.";

// Whether MoosPause is signed in to this account (#142), read from its
// sign-in on the server, and when it last paused a checkout. Signed out, it
// says how to link it: sign in from the extension's popup.
export function PauseSheet() {
	const query = useMoosPause();
	const { data: session } = authClient.useSession();
	const status = query.data;
	const signedIn = status?.signedIn ?? false;

	return (
		<Sheet
			icon="pause.circle"
			title="MoosPause"
			status={pauseDetail(status) ?? ""}
			on={signedIn}
			about={
				status && !signedIn
					? `${ABOUT} ${pauseHowTo(session?.user.email)}`
					: ABOUT
			}
		>
			{status && (signedIn || status.lastPauseAt) ? (
				<Group>
					<GroupRow
						tile={{ name: "pause.circle", on: signedIn }}
						title={signedIn ? "Signed in on Chrome" : "Signed out"}
						detail={lastPauseLine(status.lastPauseAt)}
					/>
				</Group>
			) : null}
			<SheetNote text={query.isError && !status ? LATER : null} error />
		</Sheet>
	);
}
