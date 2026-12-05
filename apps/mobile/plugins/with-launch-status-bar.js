// Light status bar icons from the app's first frame (#206). The native splash
// is ink, and until JavaScript runs Expo's root view controller asks for the
// default style, which is dark. This sets what it asks for before then.
const { withAppDelegate } = require("expo/config-plugins");

const ANCHOR = "let delegate = ReactNativeDelegate()";
const LINE = "RCTStatusBarAppearance.setStyle(.lightContent, animated: false)";

module.exports = (config) =>
	withAppDelegate(config, (mod) => {
		const { contents } = mod.modResults;
		if (contents.includes(LINE)) return mod;
		if (!contents.includes(ANCHOR))
			throw new Error("with-launch-status-bar: AppDelegate has changed");
		mod.modResults.contents = contents.replace(
			ANCHOR,
			`${LINE}\n    ${ANCHOR}`,
		);
		return mod;
	});
