import { ImportCard } from "./Transfer.tsx";
import { type ReactNode, useState } from "react";
import type { CampaignSummary, MeResponse, User } from "../../shared/types.ts";
import { bringInRegion } from "../starters.ts";
import { api, useLoad } from "../api.ts";
import { Link, navigate } from "../router.tsx";
import { Empty, ErrorLine, Field, useAction } from "../ui.tsx";

export const Logo = (): ReactNode => (
	<svg viewBox="0 0 32 32" className="logo" aria-hidden="true">
		<polygon points="16,2 28,9 28,23 16,30 4,23 4,9" />
		<polygon points="16,9 22,12.5 22,19.5 16,23 10,19.5 10,12.5" className="logo-inner" />
	</svg>
);

export function SignIn(props: { me: MeResponse; next: string; onSignedIn: () => void; lead?: ReactNode }): ReactNode {
	const [name, setName] = useState("");
	const act = useAction();
	const failed = new URLSearchParams(window.location.search).get("signin") === "failed";
	return (
		<div className="center-screen">
			<div className="card signin">
				<Logo />
				<h1>Tellus Explorer</h1>
				{props.lead ?? <p className="muted">The map your party has uncovered, the lore it has found, and what everyone gets up to between sessions.</p>}
				{failed && <p className="error">Discord did not sign you in. Please try again.</p>}
				{props.me.discord ? (
					<a className="button primary big" href={`/api/auth/discord/start?next=${encodeURIComponent(props.next)}`}>
						Sign in with Discord
					</a>
				) : (
					<p className="note">Discord sign-in has not been set up on this site yet.</p>
				)}
				{props.me.devLogin && (
					<form
						className="dev-login"
						onSubmit={(e) => {
							e.preventDefault();
							void act.run(async () => {
								await api("POST", "/api/auth/dev", { name });
								props.onSignedIn();
							});
						}}
					>
						<p className="muted small">This computer only: sign in as anyone by name, to try things out.</p>
						<div className="row">
							<input value={name} onChange={(e) => setName(e.target.value)} placeholder="A name" maxLength={40} aria-label="Name" />
							<button disabled={act.busy || !name.trim()}>Enter</button>
						</div>
						<ErrorLine error={act.error} />
					</form>
				)}
			</div>
		</div>
	);
}

export function UserMenu(props: { user: User; onSignedOut: () => void }): ReactNode {
	return (
		<span className="user-menu">
			{props.user.avatarUrl && <img src={props.user.avatarUrl} alt="" className="avatar" />}
			<span className="hide-narrow">{props.user.name}</span>
			<button
				className="ghost small"
				onClick={async () => {
					await api("POST", "/api/auth/logout");
					navigate("/");
					props.onSignedOut();
				}}
			>
				Sign out
			</button>
		</span>
	);
}

export function Home(props: { user: User; onSignedOut: () => void }): ReactNode {
	const list = useLoad<{ campaigns: CampaignSummary[] }>("/api/campaigns");
	const [name, setName] = useState("");
	const [tagline, setTagline] = useState("");
	const [withLore, setWithLore] = useState(true);
	const [withRegion, setWithRegion] = useState(false);
	const act = useAction();

	const create = (): void =>
		void act.run(async () => {
			const { id } = await api<{ id: string }>("POST", "/api/campaigns", { name, tagline });
			// The region first: its library is the newer telling, and the older pack then fills in only what is missing.
			if (withRegion) await bringInRegion(`/api/campaigns/${id}`, "nightbloom");
			if (withLore) await api("POST", `/api/campaigns/${id}/lore/import-pack`, { pack: "tellus" });
			navigate(withRegion ? `/c/${id}/map` : `/c/${id}/table`);
		});

	return (
		<div className="page">
			<header className="topbar">
				<Link to="/" className="brand">
					<Logo />
					<span>Tellus Explorer</span>
				</Link>
				<span className="spacer" />
				<UserMenu user={props.user} onSignedOut={props.onSignedOut} />
			</header>
			<main className="narrow">
				<h1>Your campaigns</h1>
				{list.error && <p className="error">{list.error.message}</p>}
				{list.data && list.data.campaigns.length === 0 && <Empty>You are not in a campaign yet. Start one below, or open an invitation link from your DM.</Empty>}
				<div className="campaign-list">
					{list.data?.campaigns.map((c) => (
						<Link key={c.id} to={`/c/${c.id}`} className="card campaign-card">
							<h2>{c.name}</h2>
							{c.tagline && <p className="muted">{c.tagline}</p>}
							<span className="chip">{c.role === "owner" || c.role === "dm" ? "You run this" : c.role === "spectator" ? "Spectator" : "Player"}</span>
						</Link>
					))}
				</div>

				<section className="card">
					<h2>Start a campaign</h2>
					<p className="muted">You will be its DM. Each campaign has its own maps, places, lore and players.</p>
					<Field label="Name">
						<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="The Nightbloom Saga" />
					</Field>
					<Field label="One line about it" hint="Optional.">
						<input value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={200} />
					</Field>
					<label className="check">
						<input type="checkbox" checked={withRegion} onChange={(e) => setWithRegion(e.target.checked)} />
						<span>
							Start in Blue Bend: a map of the Mithril Path and the Grand Fissure, with the Nightbloom history of Tellus and the Blue Bend guide in the library.{" "}
							<span className="muted">The party starts in Blue Bend knowing the road. The library entries are your handouts, so players can read them from the start.</span>
						</span>
					</label>
					<label className="check">
						<input type="checkbox" checked={withLore} onChange={(e) => setWithLore(e.target.checked)} />
						<span>
							Bring in the lore of Tellus: its history and gods, from your handouts. <span className="muted">All of it stays hidden from players until you reveal it, and you can edit or delete any of it.</span>
						</span>
					</label>
					<button className="primary" disabled={act.busy || !name.trim()} onClick={create}>
						Start campaign
					</button>
					<ErrorLine error={act.error} />
				</section>
				<ImportCard />
			</main>
		</div>
	);
}
