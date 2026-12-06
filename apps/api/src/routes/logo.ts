// Shop logos (#267, D4): icons of shops on Moosa's own list, keyed by their
// website. Signed-in only, like every other route; the app sends its session
// with the image request.
import { Hono } from "hono";
import { auth } from "../auth";
import { logoImage } from "../lib/period/logos";

export const logo = new Hono().get("/:domain", async (c) => {
	const session = await auth.api.getSession({ headers: c.req.raw.headers });
	if (!session) return c.json({ error: "Unauthorized" }, 401);
	const image = await logoImage(c.req.param("domain"));
	if (!image) return c.body(null, 404);
	return c.body(image.body, 200, {
		"Content-Type": image.type,
		"Cache-Control": "private, max-age=604800",
	});
});
