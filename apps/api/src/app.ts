import { Hono } from "hono";
import { auth } from "./auth";
import { dotwire } from "./dotwire";
import { chat } from "./routes/chat";
import { posts } from "./routes/posts";
import { purchaseCheck, reflections } from "./routes/purchase-check";
import { users } from "./routes/users";

export const app = new Hono()
	.basePath("/api")
	.on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw))
	.post("/dotwire/presend", (c) => dotwire.handlePresendWebhook(c.req.raw))
	.post("/dotwire/postsend", (c) => dotwire.handlePostSendWebhook(c.req.raw))
	.route("/chat", chat)
	.route("/posts", posts)
	.route("/purchase-check", purchaseCheck)
	.route("/reflections", reflections)
	.route("/users", users);

export type AppType = typeof app;
