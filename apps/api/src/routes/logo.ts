// Shop logos (#267, D4). Public on purpose: it only serves icons of shops on
// Moosa's own list, keyed by their website, so it says nothing about anyone.
import { Hono } from "hono";
import { logoImage } from "../lib/period/logos";

export const logo = new Hono().get("/:domain", async (c) => {
	const image = await logoImage(c.req.param("domain"));
	if (!image) return c.body(null, 404);
	return c.body(image.body, 200, {
		"Content-Type": image.type,
		"Cache-Control": "public, max-age=604800",
	});
});
