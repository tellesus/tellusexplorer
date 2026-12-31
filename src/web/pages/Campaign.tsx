// The frame around one campaign: its name, the tabs, and the DM's "view as" switch.

import { type ReactNode, createContext, useContext, useEffect } from "react";
import { BastionsPage } from "../../modules/bastion/ui/BastionsPage.tsx";
import { PartyPage } from "../../modules/characters/ui/PartyPage.tsx";
import type { InboxView } from "../../modules/downtime/rules.ts";
import { DowntimePage } from "../../modules/downtime/ui/DowntimePage.tsx";
import { JournalPage } from "../../modules/lore/ui/JournalPage.tsx";
import { LorePage } from "../../modules/lore/ui/LorePage.tsx";
import { MapPage } from "../../modules/map/ui/MapPage.tsx";
import { PuzzlesPage } from "../../modules/puzzles/ui/PuzzlesPage.tsx";
import { type CampaignDetail, type User, isDmRole } from "../../shared/types.ts";
import { setViewAs, useLoad, useViewAs } from "../api.ts";
import { useLive } from "../live.ts";
import { Link } from "../router.tsx";
import { Logo, UserMenu } from "./Home.tsx";
import { InboxPage } from "./Inbox.tsx";
import { TablePage } from "./Table.tsx";
import { TimelinePage } from "./Timeline.tsx";
import { WorldPage } from "./World.tsx";

export interface CampaignCtx {
	campaign: CampaignDetail;
	/** Start of every server address for this campaign. */
	base: string;
	/** Start of every page address for this campaign. */
	path: string;
	/** May use the DM's tools right now (false while previewing as a player). */
	isDm: boolean;
	/** Really a DM, whatever is being previewed. */
	realDm: boolean;
	user: User;
	reload: () => Promise<void>;
}
const Ctx = createContext<CampaignCtx | null>(null);
export const useCampaign = (): CampaignCtx => useContext(Ctx)!;

// A feature module adds its tab here.
const TABS = [
	{ id: "map", name: "Map" },
	{ id: "library", name: "Library" },
	{ id: "journal", name: "Journal" },
	{ id: "party", name: "Party" },
	{ id: "downtime", name: "Downtime" },
	{ id: "puzzles", name: "Puzzles" },
	{ id: "bastions", name: "Bastions" },
	{ id: "world", name: "World" },
	{ id: "timeline", name: "Timeline" },
	{ id: "table", name: "Table" },
];

export function CampaignPage(props: { cid: string; section: string; arg?: string; user: User; onSignedOut: () => void }): ReactNode {
	const base = `/api/campaigns/${props.cid}`;
	const path = `/c/${props.cid}`;
	const camp = useLoad<CampaignDetail>(base, ["member.", "session.", "campaign."]);
	useLive(camp.data ? props.cid : null);
	const viewAs = useViewAs();
	// How much is waiting on the DM. Asked for only by a DM; looked at again on each change of page.
	const inbox = useLoad<InboxView>(camp.data && isDmRole(camp.data.role) ? `${base}/inbox` : null, ["character.", "downtime.", "bastion.", "puzzle.", "clock.", "project."]);
	const reloadInbox = inbox.reload;
	useEffect(() => void reloadInbox(), [props.section, reloadInbox]);
	// Leaving a campaign ends any preview.
	useEffect(() => () => setViewAs(null), []);

	if (camp.loading && !camp.data) return <div className="center-screen muted">Unrolling the map…</div>;
	if (!camp.data) {
		return (
			<div className="center-screen">
				<div className="card signin">
					<h1>No such campaign</h1>
					<p className="muted">Either it does not exist or you are not part of it.</p>
					<Link to="/" className="button">
						Your campaigns
					</Link>
				</div>
			</div>
		);
	}
	const campaign = camp.data;
	const ctx: CampaignCtx = { campaign, base, path, isDm: isDmRole(campaign.role), realDm: isDmRole(campaign.realRole), user: props.user, reload: camp.reload };
	const players = campaign.members.filter((m) => !isDmRole(m.role));
	const previewName = viewAs === "party" ? "the party" : campaign.members.find((m) => m.userId === viewAs)?.name;

	return (
		<Ctx.Provider value={ctx}>
			<div className="page">
				<header className="topbar">
					<Link to="/" className="brand" title="All your campaigns">
						<Logo />
					</Link>
					<Link to={path} className="campaign-name">
						{campaign.name}
					</Link>
					<nav className="tabs">
						{TABS.map((t) => (
							<Link key={t.id} to={`${path}/${t.id}`} className={props.section === t.id ? "tab active" : "tab"}>
								{t.name}
							</Link>
						))}
						{ctx.isDm && (
							<Link to={`${path}/inbox`} className={props.section === "inbox" ? "tab active" : "tab"}>
								Inbox{inbox.data?.count ? <span className="count">{inbox.data.count}</span> : null}
							</Link>
						)}
					</nav>
					<span className="spacer" />
					{campaign.currentSession && <span className="chip live">Session {campaign.currentSession.number} in play</span>}
					{ctx.realDm && (
						<label className="view-as" title="See the campaign exactly as a player does">
							<span className="hide-narrow">View as</span>
							<select value={viewAs ?? ""} onChange={(e) => setViewAs(e.target.value || null)}>
								<option value="">DM</option>
								<option value="party">The party</option>
								{players.map((m) => (
									<option key={m.userId} value={m.userId}>
										{m.name}
									</option>
								))}
							</select>
						</label>
					)}
					<UserMenu user={props.user} onSignedOut={props.onSignedOut} />
				</header>
				{viewAs && ctx.realDm && (
					<div className="preview-bar">
						You are seeing what {previewName ?? "a player"} sees. Nothing here can be changed while previewing.{" "}
						<button className="ghost small" onClick={() => setViewAs(null)}>
							Back to DM view
						</button>
					</div>
				)}
				<main className={props.section === "map" || (props.section === "bastions" && props.arg) ? "fill" : "narrow"}>
					{props.section === "map" && <MapPage mapId={props.arg} />}
					{props.section === "library" && <LorePage entryId={props.arg} />}
					{props.section === "journal" && <JournalPage />}
					{props.section === "party" && <PartyPage characterId={props.arg} />}
					{props.section === "downtime" && <DowntimePage />}
					{props.section === "puzzles" && <PuzzlesPage boxId={props.arg} />}
					{props.section === "inbox" && ctx.isDm && <InboxPage onChanged={() => void inbox.reload()} />}
					{props.section === "bastions" && <BastionsPage bastionId={props.arg} />}
					{props.section === "world" && <WorldPage part={props.arg} />}
					{props.section === "timeline" && <TimelinePage />}
					{props.section === "table" && <TablePage />}
				</main>
			</div>
		</Ctx.Provider>
	);
}
