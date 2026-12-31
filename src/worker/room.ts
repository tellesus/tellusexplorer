// One of these exists per campaign while anyone has it open. It holds each open page's
// connection and passes on a word when something happens, so pages can fetch what
// changed. It never carries content: only the kind of thing ("lore.shared"), and only
// to the people the event was for. What they then see is decided by the normal routes.

import { DurableObject } from "cloudflare:workers";

export class CampaignRoom extends DurableObject {
	constructor(ctx: DurableObjectState, env: unknown) {
		super(ctx, env as never);
		// Keep-alive pings are answered without waking this object.
		this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
	}

	/** A page connects. The Worker has already checked who it is; `u` and `dm` come from it, not from the browser. */
	override async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		const user = url.searchParams.get("u") ?? "";
		if (request.headers.get("Upgrade") !== "websocket" || !user) return new Response("Expected a WebSocket.", { status: 426 });
		const pair = new WebSocketPair();
		this.ctx.acceptWebSocket(pair[1], [`u:${user}`, url.searchParams.get("dm") === "1" ? "dm" : "player"]);
		return new Response(null, { status: 101, webSocket: pair[0] });
	}

	/** Tell the people an event was for. `audience` is "party", "dm" or one person's id; the DMs always hear. */
	async poke(audience: string, kind: string, from: string): Promise<void> {
		const targets = audience === "party" ? this.ctx.getWebSockets() : [...new Set([...this.ctx.getWebSockets("dm"), ...(audience === "dm" ? [] : this.ctx.getWebSockets(`u:${audience}`))])];
		const message = JSON.stringify({ kind, from });
		for (const ws of targets) {
			try {
				ws.send(message);
			} catch {
				// A connection that has gone away is cleaned up by the runtime.
			}
		}
	}

	/** Someone left the campaign or changed role: their pages reconnect and are checked again. */
	async drop(user: string): Promise<void> {
		for (const ws of this.ctx.getWebSockets(`u:${user}`)) ws.close(4001, "Reconnect");
	}

	override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
		try {
			ws.close(code === 1005 || code === 1006 ? 1000 : code);
		} catch {
			// already closed
		}
	}
}
