// The line a campaign page keeps open to the server. The server sends one word when
// something happens ("lore.shared"); lists that care fetch themselves again (see useLoad).
// Nothing is lost if the line cannot be opened: pages still update when you act or move.

import { useEffect } from "react";
import { TAB, announce } from "./api.ts";

export function useLive(campaignId: string | null): void {
	useEffect(() => {
		if (!campaignId || typeof WebSocket === "undefined") return;
		let ws: WebSocket | null = null;
		let stopped = false;
		let failures = 0;
		let wasOpen = false;
		let timer = 0;
		const open = (): void => {
			ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/campaigns/${campaignId}/live`);
			ws.onopen = () => {
				// Coming back after a gap: anything may have changed while the line was down.
				if (wasOpen || failures > 0) announce("*");
				wasOpen = true;
				failures = 0;
			};
			ws.onmessage = (e) => {
				if (typeof e.data !== "string" || e.data === "pong") return;
				try {
					const m = JSON.parse(e.data) as { kind?: string; from?: string };
					if (m.kind && m.from !== TAB) announce(m.kind);
				} catch {
					// not for us
				}
			};
			ws.onclose = () => {
				ws = null;
				if (stopped || ++failures > 12) return;
				timer = window.setTimeout(open, Math.min(30_000, 500 * 2 ** failures));
			};
		};
		open();
		// Some networks drop a line that says nothing for a minute.
		const ping = window.setInterval(() => {
			if (ws?.readyState === WebSocket.OPEN) ws.send("ping");
		}, 30_000);
		return () => {
			stopped = true;
			window.clearTimeout(timer);
			window.clearInterval(ping);
			ws?.close();
		};
	}, [campaignId]);
}
