import { type ReactNode, useState } from "react";
import type { MeResponse } from "../../shared/types.ts";
import { api, useLoad } from "../api.ts";
import { Link, navigate } from "../router.tsx";
import { ErrorLine, Field, useAction } from "../ui.tsx";
import { Logo, SignIn } from "./Home.tsx";

export function InvitePage(props: { code: string; me: MeResponse; onSignedIn: () => void }): ReactNode {
	const invite = useLoad<{ campaignName: string; role: string }>(`/api/invites/${props.code}`);
	const [displayName, setDisplayName] = useState(props.me.user?.name ?? "");
	const act = useAction();

	if (invite.loading) return <div className="center-screen muted">Reading the invitation…</div>;
	if (!invite.data) {
		return (
			<div className="center-screen">
				<div className="card signin">
					<Logo />
					<h1>This invitation is no longer good</h1>
					<p className="muted">It may have expired or been used up. Ask your DM for a new link.</p>
					<Link to="/" className="button">
						Go to your campaigns
					</Link>
				</div>
			</div>
		);
	}
	const role = invite.data.role === "dm" ? "a DM" : invite.data.role === "spectator" ? "a spectator" : "a player";
	if (!props.me.user) {
		return (
			<SignIn
				me={props.me}
				next={`/invite/${props.code}`}
				onSignedIn={props.onSignedIn}
				lead={
					<p>
						You are invited to join <strong>{invite.data.campaignName}</strong> as {role}. Sign in to accept.
					</p>
				}
			/>
		);
	}
	return (
		<div className="center-screen">
			<div className="card signin">
				<Logo />
				<h1>{invite.data.campaignName}</h1>
				<p>You are invited to join as {role}.</p>
				<Field label="The name the table will see" hint="You can change it later.">
					<input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={40} placeholder={props.me.user.name} />
				</Field>
				<button
					className="primary big"
					disabled={act.busy}
					onClick={() =>
						void act.run(async () => {
							const r = await api<{ campaignId: string }>("POST", `/api/invites/${props.code}/accept`, { displayName: displayName.trim() || undefined });
							navigate(`/c/${r.campaignId}`);
						})
					}
				>
					Join the campaign
				</button>
				<ErrorLine error={act.error} />
			</div>
		</div>
	);
}
