// Bundles the MoosPause extension into dist/ (load that folder unpacked in Chrome).
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = dirname(fileURLToPath(import.meta.url));
const watch = process.argv.includes("--watch");
// --test builds into dist-test/ with an open shadow root so Playwright can
// reach the overlay. Everything else is identical to the real build.
const test = process.argv.includes("--test");
const outdir = join(root, test ? "dist-test" : "dist");

rmSync(outdir, { recursive: true, force: true });
mkdirSync(outdir, { recursive: true });
cpSync(join(root, "static"), outdir, { recursive: true });

const options = {
	entryPoints: {
		content: join(root, "src/content.ts"),
		background: join(root, "src/background.ts"),
		options: join(root, "src/options.ts"),
	},
	outdir,
	bundle: true,
	format: "iife",
	target: "chrome120",
	loader: { ".css": "text" },
	legalComments: "none",
	define: { MOOSPAUSE_SHADOW_MODE: test ? '"open"' : '"closed"' },
	logLevel: "info",
};

if (watch) {
	const ctx = await esbuild.context(options);
	await ctx.watch();
} else {
	await esbuild.build(options);
}
