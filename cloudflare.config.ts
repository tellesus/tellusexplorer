import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/worker/index.ts" with { type: "cf-worker" };

// One Worker serves the site files and the API. `mode` is "development" under `cf dev`,
// "test" under the tests and "production" for a build or deploy.
export default defineConfig(({ mode }) => ({
	worker: {
		name: "tellus-explorer",
		compatibilityDate: "2026-12-08",
		entrypoint,
		assets: {
			notFoundHandling: "single-page-application" as const,
			runWorkerFirst: ["/api/*"],
		},
		observability: { enabled: true },
		// One room per campaign passes word to open pages when something changes (src/worker/room.ts).
		exports: {
			CampaignRoom: exports.durableObject({ storage: "sqlite" }),
		},
		env: {
			DB: bindings.d1({ name: "tellus-explorer" }),
			FILES: bindings.r2({ name: "tellus-explorer-files" }),
			DISCORD_CLIENT_ID: bindings.secret(),
			DISCORD_CLIENT_SECRET: bindings.secret(),
			// The "type a name and you are in" login exists only off production, and the
			// Worker also refuses it for any address that is not this computer.
			DEV_LOGIN: bindings.text(mode === "production" ? "off" : "on"),
		},
	},
}));
