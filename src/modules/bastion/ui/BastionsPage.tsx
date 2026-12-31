// Every bastion in the campaign that you may see, the way to propose a new one, and
// the DM's call for a bastion turn.

import { type ReactNode, useState } from "react";
import { api, sendForm, useLoad } from "../../../web/api.ts";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { Link, navigate } from "../../../web/router.tsx";
import { Empty, ErrorLine, Field, Modal, useAction } from "../../../web/ui.tsx";
import type { BastionCard, BastionList } from "../rules.ts";
import { Builder, fmt } from "./Builder.tsx";

export function BastionsPage(props: { bastionId?: string }): ReactNode {
	if (props.bastionId) return <Builder key={props.bastionId} id={props.bastionId} />;
	return <List />;
}

function List(): ReactNode {
	const { base, isDm, campaign } = useCampaign();
	const list = useLoad<BastionList>(`${base}/bastions`, ["bastion.", "member."]);
	const action = useAction();
	const [making, setMaking] = useState(false);
	const [calling, setCalling] = useState(false);
	const all = list.data?.bastions ?? [];
	const waiting = all.filter((b) => b.status === "proposed");
	const standing = all.filter((b) => b.status === "approved");
	const drafts = all.filter((b) => b.status === "returned");
	const canMake = campaign.role !== "spectator";
	const behind = standing.filter((b) => b.turnsWaiting > 0);
	const offered = all.filter((b) => b.offer?.toMe);

	return (
		<div className="bastions">
			<div className="row">
				<h1 className="grow">Bastions</h1>
				{isDm && standing.length > 0 && (
					<button onClick={() => setCalling(true)} title="Every approved bastion gets a turn to take">
						Call a bastion turn
					</button>
				)}
				{canMake && (
					<button className="primary" onClick={() => setMaking(true)}>
						{isDm ? "Found a bastion" : "Propose a bastion"}
					</button>
				)}
			</div>
			<p className="muted">
				A stronghold of your own: lay it out on a grid, staff it, and give its facilities orders each bastion turn.
				{list.data ? ` Bastion turns called so far: ${list.data.turn}.` : ""}
				{!isDm && " A new bastion is a proposal until the DM approves it."}
			</p>
			<ErrorLine error={action.error ?? list.error?.message ?? null} />

			{offered.length > 0 && (
				<>
					<h2>Offered to you</h2>
					<div className="bastion-cards">
						{offered.map((b) => (
							<Card key={b.id} b={b} />
						))}
					</div>
				</>
			)}
			{isDm && waiting.length > 0 && (
				<>
					<h2>Waiting for your word</h2>
					<div className="bastion-cards">
						{waiting.map((b) => (
							<Card key={b.id} b={b} />
						))}
					</div>
				</>
			)}
			{!isDm && [...waiting, ...drafts].length > 0 && (
				<>
					<h2>Your proposals</h2>
					<div className="bastion-cards">
						{[...drafts, ...waiting].map((b) => (
							<Card key={b.id} b={b} />
						))}
					</div>
				</>
			)}
			{isDm && drafts.length > 0 && (
				<>
					<h2>Sent back to their players</h2>
					<div className="bastion-cards">
						{drafts.map((b) => (
							<Card key={b.id} b={b} />
						))}
					</div>
				</>
			)}

			{(standing.length > 0 || all.length > 0) && <h2>Standing</h2>}
			{standing.length > 0 && (
				<div className="bastion-cards">
					{standing.map((b) => (
						<Card key={b.id} b={b} />
					))}
				</div>
			)}
			{!list.loading && standing.length === 0 && <Empty>{all.length ? "No bastion has been approved yet." : isDm ? "No bastions yet. Players can propose one, or you can found one for them." : "No bastions yet. Propose yours and the DM will look it over."}</Empty>}

			{making && <NewBastion onClose={() => setMaking(false)} />}
			{calling && (
				<Modal title="Call a bastion turn" onClose={() => setCalling(false)}>
					<p>Every approved bastion gets one more turn to take: its owner gives orders (or has it Maintain) and the server rolls what happens. This goes on the timeline for the party to see.</p>
					{behind.length > 0 && (
						<p className="muted small">
							Still to take an earlier turn: {behind.map((b) => `${b.name} (${b.turnsWaiting})`).join(", ")}. Turns pile up; none are lost.
						</p>
					)}
					<div className="row">
						<span className="spacer" />
						<button onClick={() => setCalling(false)}>Not yet</button>
						<button
							className="primary"
							disabled={action.busy}
							onClick={() =>
								void action.run(async () => {
									await api("POST", `${base}/bastions/turn`, {});
									await list.reload();
									setCalling(false);
								})
							}
						>
							Call turn {(list.data?.turn ?? 0) + 1}
						</button>
					</div>
				</Modal>
			)}
		</div>
	);
}

function Card(props: { b: BastionCard }): ReactNode {
	const { b } = props;
	const { base, path } = useCampaign();
	const s = b.summary;
	return (
		<Link to={`${path}/bastions/${b.id}`} className={`bastion-card ${b.status}`}>
			{b.artFileId ? <img className="bastion-art" src={`${base}/files/${b.artFileId}`} alt="" /> : <div className="bastion-art blank">{b.name.slice(0, 1).toUpperCase()}</div>}
			<div className="bastion-card-body">
				<h3>{b.name}</h3>
				<div className="muted small">
					{s.character ? `${s.character} · ` : ""}
					{b.ownerName}
					{b.mine ? " (you)" : ""}
				</div>
				<div className="row wrap tight">
					{b.status === "proposed" && <span className="chip secret">Proposal</span>}
					{b.status === "returned" && <span className="chip rumour-debunked">Sent back</span>}
					{b.offer && <span className={`chip ${b.offer.toMe ? "live" : "quiet"}`}>{b.offer.toMe ? (b.offer.want ? `Offered to you for ${b.offer.want.name}` : "Offered to you") : `On offer to ${b.offer.toName}`}</span>}
					{b.turnsWaiting > 0 && <span className="chip live">{b.turnsWaiting === 1 ? "Turn waiting" : `${b.turnsWaiting} turns waiting`}</span>}
					{s.pending && <span className="chip live">Event waiting</span>}
					<span className="chip quiet">Level {s.level}</span>
					<span className="chip quiet">{fmt(s.gold)} GP</span>
					<span className="chip quiet">{s.defenders} defenders</span>
				</div>
				<p className="small muted clamp">{s.specials.length ? s.specials.join(" · ") : b.pitch || "No special facilities yet."}</p>
			</div>
		</Link>
	);
}

function NewBastion(props: { onClose: () => void }): ReactNode {
	const { base, path, isDm, campaign, user } = useCampaign();
	const action = useAction();
	const [name, setName] = useState("");
	const [character, setCharacter] = useState("");
	const [level, setLevel] = useState(5);
	const [pitch, setPitch] = useState("");
	const [owner, setOwner] = useState(user.id);
	const [art, setArt] = useState<File | null>(null);

	const create = (): Promise<boolean> =>
		action.run(async () => {
			const made = await api<{ id: string }>("POST", `${base}/bastions`, { name, character, level, pitch, ...(isDm && owner !== user.id ? { ownerId: owner } : {}) });
			if (art) {
				const form = new FormData();
				form.set("file", art);
				form.set("purpose", "bastion-art");
				const file = await sendForm<{ id: string }>(`${base}/files`, form);
				await api("PATCH", `${base}/bastions/${made.id}`, { artFileId: file.id });
			}
			navigate(`${path}/bastions/${made.id}`);
		});

	return (
		<Modal title={isDm ? "Found a bastion" : "Propose a bastion"} onClose={props.onClose}>
			<Field label="What is it called?">
				<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus placeholder="Rimwatch, the Old Assay Office…" />
			</Field>
			<div className="two">
				<Field label="Whose is it?" hint="The character">
					<input value={character} onChange={(e) => setCharacter(e.target.value)} maxLength={80} />
				</Field>
				<Field label="Character level" hint="Special facilities start at level 5">
					<input type="number" min={1} max={20} value={level} onChange={(e) => setLevel(Math.min(20, Math.max(1, Number(e.target.value) || 1)))} />
				</Field>
			</div>
			{isDm && (
				<Field label="Player">
					<select value={owner} onChange={(e) => setOwner(e.target.value)}>
						{campaign.members
							.filter((m) => m.role !== "spectator")
							.map((m) => (
								<option key={m.userId} value={m.userId}>
									{m.name}
									{m.userId === user.id ? " (you)" : ""}
								</option>
							))}
					</select>
				</Field>
			)}
			<Field label={isDm ? "About it" : "Your pitch to the DM"} hint="What the place is, where it stands, how the character came by it.">
				<textarea rows={4} value={pitch} onChange={(e) => setPitch(e.target.value)} maxLength={4000} />
			</Field>
			<Field label="A picture (optional)" hint="PNG, JPEG or WebP, up to 5 MB.">
				<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setArt(e.target.files?.[0] ?? null)} />
			</Field>
			<p className="muted small">It starts with a Roomy Kitchen and a Cramped Bedroom already standing. You build and lay out the rest next.</p>
			<ErrorLine error={action.error} />
			<div className="row">
				<span className="spacer" />
				<button onClick={props.onClose}>Cancel</button>
				<button className="primary" disabled={!name.trim() || action.busy} onClick={() => void create()}>
					{isDm ? "Found it" : "Start the proposal"}
				</button>
			</div>
		</Modal>
	);
}
