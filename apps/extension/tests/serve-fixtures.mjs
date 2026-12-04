// Serves the fake shop (test-fixtures/) and, for tests, two fake Moosa APIs.
// Standalone: `pnpm --filter @moosa/extension fixtures` -> http://127.0.0.1:4599/shop/en/product.html
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(
	dirname(fileURLToPath(import.meta.url)),
	"..",
	"test-fixtures",
);
const types = {
	".html": "text/html; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
};

export function serveFixtures(port = 4599) {
	const server = createServer(async (req, res) => {
		const path = normalize(
			decodeURIComponent(new URL(req.url, "http://x").pathname),
		);
		const file = join(root, path.endsWith("/") ? `${path}index.html` : path);
		if (!file.startsWith(root)) {
			res.writeHead(403).end();
			return;
		}
		try {
			const body = await readFile(file);
			res.writeHead(200, {
				"content-type": types[extname(file)] ?? "application/octet-stream",
			});
			res.end(body);
		} catch {
			res.writeHead(404).end("not found");
		}
	});
	return new Promise((resolve) =>
		server.listen(port, "127.0.0.1", () => resolve(server)),
	);
}

/**
 * A stand-in for the Moosa API that records every request it receives.
 * `delayMs` simulates a slow server.
 */
export function serveFakeApi(port, { delayMs = 0 } = {}) {
	const requests = [];
	let lastCheckId = null;
	const server = createServer((req, res) => {
		let raw = "";
		req.on("data", (c) => {
			raw += c;
		});
		req.on("end", async () => {
			const body = raw ? JSON.parse(raw) : null;
			requests.push({
				method: req.method,
				url: req.url,
				headers: req.headers,
				body,
			});
			await new Promise((r) => setTimeout(r, delayMs));
			res.setHeader("content-type", "application/json");
			if (req.method === "POST" && req.url === "/api/purchase-check") {
				lastCheckId = randomUUID();
				res.end(
					JSON.stringify({
						checkId: lastCheckId,
						alignment: "aligned",
						question:
							"From the server: this fits your fitness goal. Is it within budget?",
						goalWords: "your fitness goal",
					}),
				);
			} else if (
				req.method === "POST" &&
				/^\/api\/purchase-check\/[^/]+\/reflection$/.test(req.url)
			) {
				res.end(JSON.stringify({ ok: true }));
			} else {
				res.statusCode = 404;
				res.end("{}");
			}
		});
	});
	return new Promise((resolve) =>
		server.listen(port, "127.0.0.1", () =>
			resolve({ server, requests, lastCheckId: () => lastCheckId }),
		),
	);
}

if (import.meta.url === `file://${process.argv[1]}`) {
	await serveFixtures();
	console.log("Fake shop: http://127.0.0.1:4599/shop/en/product.html");
	console.log("           http://127.0.0.1:4599/shop/hu/termek.html");
}
