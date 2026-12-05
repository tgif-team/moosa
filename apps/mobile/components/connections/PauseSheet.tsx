import { Sheet } from "./Sheet";

// TODO(#21): the extension can't sign in to an account yet. Once #21 lands,
// show whether it's linked and when it last checked in.
export function PauseSheet() {
	return (
		<Sheet
			icon="pause.circle"
			title="MoosPause"
			status="Not connected yet"
			on={false}
			about="The Chrome extension that gives you a moment to think at checkout. Linking it to your account is coming soon."
		/>
	);
}
