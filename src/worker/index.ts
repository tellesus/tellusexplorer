// The Worker: one small web server. It answers /api/*; every other address is the
// browser app's files, served by Cloudflare without running this code at all.

import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { bastionApi } from "../modules/bastion/api.ts";
import { charactersApi } from "../modules/characters/api.ts";
import { downtimeApi } from "../modules/downtime/api.ts";
import { puzzlesApi } from "../modules/puzzles/api.ts";
import { coreApi } from "../modules/core/api.ts";
import { loreApi } from "../modules/lore/api.ts";
import { mapApi } from "../modules/map/api.ts";
import { starterApi } from "../modules/map/starter.ts";
import { type App, HttpError } from "./app.ts";
import { authApi, campaignAccess, requireUser } from "./auth.ts";
import { ensureSchema } from "./db.ts";

const app = new Hono<App>();

app.onError((err, c) => {
	if (err instanceof HttpError) return c.json({ error: err.message }, err.status as ContentfulStatusCode);
	console.error(err);
	return c.json({ error: "Something went wrong on the server." }, 500);
});

app.use("/api/*", async (c, next) => {
	await ensureSchema(c.env.DB);
	// Anything that changes data must carry this header. A form on another site cannot
	// add it, so another site cannot act with a signed-in person's cookie.
	if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method) && c.req.header("X-TX") !== "1") {
		return c.json({ error: "This request did not come from the app." }, 403);
	}
	await next();
	if (!c.res.headers.has("Cache-Control")) c.res.headers.set("Cache-Control", "no-store");
});

// Everything under a campaign needs a signed-in member of that campaign.
app.use("/api/campaigns/:cid", requireUser, campaignAccess);
app.use("/api/campaigns/:cid/*", requireUser, campaignAccess);

app.route("/api", authApi);
app.route("/api", coreApi);
// A new feature module is one more line here.
app.route("/api/campaigns/:cid", mapApi);
app.route("/api/campaigns/:cid", starterApi);
app.route("/api/campaigns/:cid", loreApi);
app.route("/api/campaigns/:cid", bastionApi);
app.route("/api/campaigns/:cid", charactersApi);
app.route("/api/campaigns/:cid", downtimeApi);
app.route("/api/campaigns/:cid", puzzlesApi);

app.all("/api/*", (c) => c.json({ error: "Not found." }, 404));

export default { fetch: app.fetch } satisfies ExportedHandler<App["Bindings"]>;
