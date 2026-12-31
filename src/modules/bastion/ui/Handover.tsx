// A bastion changing hands: the offer waiting on it, and the ways to pass it on. A
// player offers and the other accepts; the DM gives, with nothing to accept.

import { type ReactNode, useState } from "react";
import { api, useLoad } from "../../../web/api.ts";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { ErrorLine, Field, Modal, useAction } from "../../../web/ui.tsx";
import type { BastionList, BastionView } from "../rules.ts";
import type { BastionState } from "./Builder.tsx";

/** The offer on this bastion, for the three who are told of it: its owner, the person offered it, and the DM. */
export function OfferNotice(props: { st: BastionState; view: BastionView }): ReactNode {
	const { st, view } = props;
	const { isDm } = useCampaign();
	const action = useAction();
	const o = view.offer;
	if (!o) return null;
	const send = (method: "POST" | "DELETE", tail: string): Promise<boolean> =>
		action.run(async () => {
			await api(method, `${st.url}/offer${tail}`, method === "POST" ? {} : undefined);
			await st.reload();
		});
	return (
		<section className="b-proposal b-offer">
			<h3>{o.toMe ? `${view.ownerName} is offering you this bastion` : `On offer to ${o.toName}`}</h3>
			{o.want && <p className="small">{o.toMe ? `In exchange for your bastion ${o.want.name}. The two change owners together.` : `In exchange for their bastion ${o.want.name}. The two change owners together.`}</p>}
			{o.note && <p className="pre small">“{o.note}”</p>}
			{o.toMe ? (
				<>
					<p className="muted small">Everything comes with it: the treasury, stores, staff, orders under way, any turns waiting and its notes.</p>
					<div className="row tight">
						<button className="small primary" disabled={action.busy} onClick={() => void send("POST", "/accept")}>
							{o.want ? "Accept the trade" : "Accept it"}
						</button>
						<button className="small" disabled={action.busy} onClick={() => void send("DELETE", "")}>
							Turn it down
						</button>
					</div>
				</>
			) : (
				<>
					<p className="muted small">It changes hands when {o.toName} accepts.</p>
					{(view.mine || isDm) && (
						<button className="small" disabled={action.busy} onClick={() => void send("DELETE", "")}>
							Take the offer back
						</button>
					)}
				</>
			)}
			<ErrorLine error={action.error} />
		</section>
	);
}

/** Who holds the bastion, and the way to pass it on. Shown to its owner and the DM. */
export function Ownership(props: { st: BastionState; view: BastionView }): ReactNode {
	const { st, view } = props;
	const { isDm, campaign } = useCampaign();
	const [mode, setMode] = useState<"give" | "offer" | null>(null);
	if (!isDm && !(view.mine && campaign.role !== "spectator")) return null;
	return (
		<details>
			<summary>Ownership</summary>
			<p className="small">
				Held by <b>{view.ownerName}</b>
				{view.mine ? " (you)" : ""}.
			</p>
			{isDm ? (
				<button className="small" onClick={() => setMode("give")}>
					Give it to someone
				</button>
			) : view.status === "approved" ? (
				<button className="small" onClick={() => setMode("offer")}>
					{view.offer ? "Offer it to someone else" : "Offer it to someone"}
				</button>
			) : (
				<p className="muted small">It can change hands once the DM has approved it.</p>
			)}
			{mode && <HandOver st={st} view={view} mode={mode} onClose={() => setMode(null)} />}
		</details>
	);
}

function HandOver(props: { st: BastionState; view: BastionView; mode: "give" | "offer"; onClose: () => void }): ReactNode {
	const { st, view, mode } = props;
	const { base, campaign } = useCampaign();
	const action = useAction();
	const people = campaign.members.filter((m) => m.role !== "spectator" && m.userId !== view.ownerId);
	const [to, setTo] = useState(people[0]?.userId ?? "");
	const [want, setWant] = useState("");
	const [note, setNote] = useState("");
	const list = useLoad<BastionList>(mode === "offer" ? `${base}/bastions` : null);
	const theirs = (list.data?.bastions ?? []).filter((b) => b.status === "approved" && b.ownerId === to && b.id !== view.id);
	const name = people.find((m) => m.userId === to)?.name ?? "";

	const go = (): Promise<boolean> =>
		action.run(async () => {
			if (mode === "give") await api("POST", `${st.url}/give`, { to });
			else await api("POST", `${st.url}/offer`, { to, note, wantId: want || null });
			await st.reload();
			props.onClose();
		});

	return (
		<Modal title={mode === "give" ? `Give ${view.name} to someone` : `Offer ${view.name} to someone`} onClose={props.onClose}>
			{people.length === 0 ? (
				<p className="muted">Nobody else in this campaign can hold a bastion yet. Once your players have joined, they will be listed here.</p>
			) : (
				<>
					<Field label="Who gets it?">
						<select
							value={to}
							onChange={(e) => {
								setTo(e.target.value);
								setWant("");
							}}
						>
							{people.map((m) => (
								<option key={m.userId} value={m.userId}>
									{m.name}
								</option>
							))}
						</select>
					</Field>
					{mode === "offer" && (
						<>
							<Field label="In exchange for" hint="Pick one of their bastions to make it a trade: the two change owners together.">
								<select value={want} onChange={(e) => setWant(e.target.value)}>
									<option value="">Nothing: a gift</option>
									{theirs.map((b) => (
										<option key={b.id} value={b.id}>
											{b.name}
										</option>
									))}
								</select>
							</Field>
							<Field label="A word to go with it (optional)">
								<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
							</Field>
						</>
					)}
					<p className="muted small">
						{mode === "give"
							? `${name} becomes the owner at once. Everything goes with it: the treasury, stores, staff, orders under way, any turns waiting and its notes.`
							: `${name} becomes the owner on accepting, and you can take the offer back until then. Everything goes with it: the treasury, stores, staff, orders under way, any turns waiting and your private notes.`}
						{mode === "offer" && view.offer ? ` This replaces your offer to ${view.offer.toName}.` : ""}
					</p>
				</>
			)}
			<ErrorLine error={action.error} />
			<div className="row">
				<span className="spacer" />
				<button onClick={props.onClose}>Cancel</button>
				{people.length > 0 && (
					<button className="primary" disabled={!to || action.busy} onClick={() => void go()}>
						{mode === "give" ? `Give it to ${name}` : want ? "Offer the trade" : "Make the offer"}
					</button>
				)}
			</div>
		</Modal>
	);
}
