import { type ReactNode, useEffect, useState } from "react";
import type { EventView } from "../../shared/types.ts";
import { api, onNews, useViewAs } from "../api.ts";
import { Empty, whenExact } from "../ui.tsx";
import { useCampaign } from "./Campaign.tsx";

export function TimelinePage(): ReactNode {
	const { base, isDm, campaign } = useCampaign();
	const viewAs = useViewAs();
	const [events, setEvents] = useState<EventView[]>([]);
	const [done, setDone] = useState(false);

	const load = async (before?: number): Promise<void> => {
		const r = await api<{ events: EventView[] }>("GET", `${base}/events${before ? `?before=${before}` : ""}`);
		setEvents((old) => (before ? [...old, ...r.events] : r.events));
		setDone(r.events.length < 60);
	};
	useEffect(() => {
		void load();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [base, viewAs]);

	// New lines appear as they happen, unless the reader has gone back through older pages.
	const short = events.length <= 60;
	useEffect(() => {
		if (!short) return;
		let timer = 0;
		const stop = onNews(() => {
			window.clearTimeout(timer);
			timer = window.setTimeout(() => void load().catch(() => undefined), 400);
		});
		return () => {
			window.clearTimeout(timer);
			stop();
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [base, viewAs, short]);

	const nameOf = (audience: string): string => (audience === "dm" ? "DM only" : audience === "party" ? "" : `Only ${campaign.members.find((m) => m.userId === audience)?.name ?? "one player"}`);

	return (
		<>
			<h1>Timeline</h1>
			<p className="muted">{isDm ? "Everything that has happened in this campaign. Lines marked DM only are not shown to players." : "What has happened in this campaign."}</p>
			{events.length === 0 && <Empty>Nothing has happened yet.</Empty>}
			<ol className="timeline">
				{events.map((e) => (
					<li key={e.id} className={e.audience === "dm" ? "dm-only" : ""}>
						<span className="time">
							{whenExact(e.createdAt)}
							{e.sessionNumber !== null && <span className="chip">Session {e.sessionNumber}</span>}
						</span>
						<span className="what">
							{e.summary}
							{isDm && nameOf(e.audience) && <span className="chip quiet">{nameOf(e.audience)}</span>}
						</span>
						{e.actor && <span className="who muted">{e.actor}</span>}
					</li>
				))}
			</ol>
			{!done && events.length > 0 && <button onClick={() => void load(events[events.length - 1]!.id)}>Older</button>}
		</>
	);
}
