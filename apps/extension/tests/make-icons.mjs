// Renders the toolbar icons into static/icons/ (run once; PNGs are committed).
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const out = join(
	dirname(fileURLToPath(import.meta.url)),
	"..",
	"static",
	"icons",
);
const browser = await chromium.launch();
for (const size of [16, 32, 48, 128]) {
	const page = await browser.newPage({
		viewport: { width: size, height: size },
	});
	const small = size < 32;
	await page.setContent(`<style>html,body{margin:0;background:transparent}</style>
<svg width="${size}" height="${size}" viewBox="0 0 128 128" xmlns="http://www.w3.org/2000/svg">
	<defs><radialGradient id="g" cx="50%" cy="45%" r="50%">
		<stop offset="0" stop-color="#7de0c4" stop-opacity=".95"/>
		<stop offset=".6" stop-color="#7de0c4" stop-opacity=".35"/>
		<stop offset="1" stop-color="#7de0c4" stop-opacity="0"/>
	</radialGradient></defs>
	<rect width="128" height="128" rx="28" fill="#121519"/>
	<circle cx="64" cy="64" r="44" fill="none" stroke="#7de0c4" stroke-opacity=".4" stroke-width="${small ? 9 : 5}"/>
	<circle cx="64" cy="64" r="30" fill="url(#g)"/>
	<circle cx="64" cy="64" r="${small ? 17 : 12}" fill="#7de0c4"/>
</svg>`);
	await page.screenshot({
		path: join(out, `icon-${size}.png`),
		omitBackground: true,
	});
}
await browser.close();
