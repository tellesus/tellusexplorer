// Factions: who they are, where your characters stand with each, the people the party
// knows there, and how much heat each character carries. The DM writes and edits here.

import { type ReactNode, useState } from "react";
import { api, useLoad } from "../../../web/api.ts";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { Empty, ErrorLine, Field, Modal, Prose, useAction } from "../../../web/ui.tsx";
import { type ContactView, DEFAULT_RANKS, FACTION_KINDS, type FactionView, type FactionsView, HEAT_BANDS, HEAT_MAX, type Rank } from "../rules.ts";

type Editing = { type: "faction"; faction: FactionView | null } | { type: "contact"; contact: ContactView | null; factionId: string | null };

export function Factions(): ReactNode {
	const { base, path, isDm } = useCampaign();
	const data = useLoad<FactionsView>(`${base}/factions`, ["faction.", "contact.", "heat.", "character.", "downtime."]);
	const act = useAction();
	const [editing, setEditing] = useState<Editing | null>(null);
	const v = data.data;
	const send = (fn: () => Promise<unknown>): Promise<boolean> =>
		act.run(async () => {
			await fn();
			await data.reload();
		});
	const saved = async (): Promise<void> => {
		setEditing(null);
		await data.reload();
	};
	const person = (p: ContactView): ReactNode => (
		<li key={p.id} className="contact">
			<div className="row">
				<span className="grow">
					<b>{p.name}</b>
					{p.role && <span className="muted">, {p.role}</span>}
				</span>
				{isDm && !p.known && <span className="chip secret">Not yet met</span>}
				{isDm && (
					<button className="ghost small" onClick={() => setEditing({ type: "contact", contact: p, factionId: p.factionId })}>
						Edit
					</button>
				)}
			</div>
			{p.note && <p className="small">{p.note}</p>}
			{isDm && p.dmNotes && <p className="dm-note small">{p.dmNotes}</p>}
		</li>
	);

	return (
		<>
			<div className="row">
				<p className="muted grow">{isDm ? "Guilds, temples, courts and crews. Each character earns standing with each one; standing brings rank, and rank can open work on the Downtime page." : "The powers you have heard of, where you stand with them, and the people you know."}</p>
				{isDm && (
					<>
						{v && v.factions.length === 0 && (
							<button className="small" disabled={act.busy} title="Two factions, two people and five kinds of work to learn from or rename" onClick={() => void send(() => api("POST", `${base}/factions/starter`, {}))}>
								Bring in an example
							</button>
						)}
						<button className="small" onClick={() => setEditing({ type: "contact", contact: null, factionId: null })}>
							Add a person
						</button>
						<button className="primary small" onClick={() => setEditing({ type: "faction", faction: null })}>
							Add a faction
						</button>
					</>
				)}
			</div>
			<ErrorLine error={act.error ?? data.error?.message ?? null} />
			{v && v.factions.length === 0 && v.loose.length === 0 && <Empty>{isDm ? "No factions yet. Add one, or bring in the example to see how standing, rank and heat work together." : "You have not heard of any factions yet."}</Empty>}

			{v?.factions.map((f) => (
				<article key={f.id} className={`card faction${f.known ? "" : " unknown"}`}>
					<div className="row">
						<h2 className="grow">{f.name}</h2>
						<span className="chip quiet">{f.kind}</span>
						{isDm && !f.known && <span className="chip secret">The party has not heard of it</span>}
						{isDm && (
							<button className="ghost small" onClick={() => setEditing({ type: "faction", faction: f })}>
								Edit
							</button>
						)}
					</div>
					{f.summary && <Prose text={f.summary} linkBase={`${path}/library`} />}
					{isDm && f.dmNotes && <p className="dm-note small">{f.dmNotes}</p>}
					{f.ranks.length > 0 && (
						<p className="rank-ladder small">
							{f.ranks.map((r) => (
								<span key={r.name} className="chip quiet" title={`Reached at ${r.at} standing`}>
									{r.name} · {r.at}
								</span>
							))}
						</p>
					)}
					{f.standing.length > 0 && (
						<table className="standing">
							<tbody>
								{f.standing.map((s) => (
									<tr key={s.characterId}>
										<th scope="row">{s.characterName}</th>
										<td>
											<b>{s.rank}</b> <span className="muted small">({s.rep} standing{s.next ? `; ${s.next.name} at ${s.next.at}` : ""})</span>
										</td>
										{isDm && (
											<td className="steps">
												<button className="small" disabled={act.busy} onClick={() => void send(() => api("POST", `${base}/factions/${f.id}/standing`, { characterId: s.characterId, rep: s.rep - 1 }))} aria-label={`Less standing for ${s.characterName}`}>
													−
												</button>
												<button className="small" disabled={act.busy} onClick={() => void send(() => api("POST", `${base}/factions/${f.id}/standing`, { characterId: s.characterId, rep: s.rep + 1 }))} aria-label={`More standing for ${s.characterName}`}>
													+
												</button>
											</td>
										)}
									</tr>
								))}
							</tbody>
						</table>
					)}
					{(f.contacts.length > 0 || isDm) && <h3>People</h3>}
					{f.contacts.length > 0 && <ul className="contacts">{f.contacts.map(person)}</ul>}
					{isDm && (
						<button className="ghost small" onClick={() => setEditing({ type: "contact", contact: null, factionId: f.id })}>
							Add someone here
						</button>
					)}
				</article>
			))}

			{v && v.loose.length > 0 && (
				<article className="card">
					<h2>{v.factions.length ? "Other people you know" : "People you know"}</h2>
					<ul className="contacts">{v.loose.map(person)}</ul>
				</article>
			)}

			{v && v.heat.length > 0 && (isDm || v.heat.some((h) => h.heat > 0)) && (
				<article className="card">
					<h2>Heat</h2>
					<p className="muted small">Unwelcome attention, from work best not talked about. It builds as you take risks and cools when you lie low.</p>
					<table className="standing">
						<tbody>
							{v.heat.map((h) => (
								<tr key={h.characterId}>
									<th scope="row">{h.characterName}</th>
									<td>
										<span className="heat-bar" aria-hidden>
											<span style={{ width: `${(100 * h.heat) / HEAT_MAX}%` }} className={`heat-fill b${HEAT_BANDS.findIndex((b) => b.name === h.band)}`} />
										</span>{" "}
										<b>{h.band}</b> <span className="muted small">({h.heat})</span>
									</td>
									{isDm && (
										<td className="steps">
											<button className="small" disabled={act.busy || h.heat <= 0} onClick={() => void send(() => api("POST", `${base}/heat`, { characterId: h.characterId, heat: h.heat - 1 }))} aria-label={`Less heat on ${h.characterName}`}>
												−
											</button>
											<button className="small" disabled={act.busy || h.heat >= HEAT_MAX} onClick={() => void send(() => api("POST", `${base}/heat`, { characterId: h.characterId, heat: h.heat + 1 }))} aria-label={`More heat on ${h.characterName}`}>
												+
											</button>
										</td>
									)}
								</tr>
							))}
						</tbody>
					</table>
				</article>
			)}

			{editing?.type === "faction" && <FactionForm faction={editing.faction} onClose={() => setEditing(null)} onSaved={saved} />}
			{editing?.type === "contact" && <ContactForm contact={editing.contact} factionId={editing.factionId} factions={v?.factions ?? []} onClose={() => setEditing(null)} onSaved={saved} />}
		</>
	);
}

function FactionForm(props: { faction: FactionView | null; onClose: () => void; onSaved: () => Promise<void> }): ReactNode {
	const { base } = useCampaign();
	const f = props.faction;
	const act = useAction();
	const [name, setName] = useState(f?.name ?? "");
	const [kind, setKind] = useState(f?.kind ?? "Guild");
	const [summary, setSummary] = useState(f?.rawSummary ?? f?.summary ?? "");
	const [dmNotes, setDmNotes] = useState(f?.dmNotes ?? "");
	const [known, setKnown] = useState(f?.known ?? false);
	const [ranks, setRanks] = useState<Rank[]>(f?.ranks ?? DEFAULT_RANKS);
	const setRank = (i: number, patch: Partial<Rank>): void => setRanks(ranks.map((r, j) => (j === i ? { ...r, ...patch } : r)));
	const save = (): Promise<boolean> =>
		act.run(async () => {
			const body = { name, kind, summary, dmNotes, known, ranks: ranks.filter((r) => r.name.trim()) };
			if (f) await api("PATCH", `${base}/factions/${f.id}`, body);
			else await api("POST", `${base}/factions`, body);
			await props.onSaved();
		});
	return (
		<Modal title={f ? `Edit ${f.name}` : "Add a faction"} onClose={props.onClose} wide>
			<div className="two">
				<Field label="Name">
					<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
				</Field>
				<Field label="What kind of thing it is">
					<select value={kind} onChange={(e) => setKind(e.target.value)}>
						{[...new Set([...FACTION_KINDS, kind])].map((k) => (
							<option key={k}>{k}</option>
						))}
					</select>
				</Field>
			</div>
			<Field label="What the party knows about it" hint="Shown to players once they have heard of it. [[Links]] to the library work here.">
				<textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={2000} />
			</Field>
			<Field label="Your notes" hint="Only you see this.">
				<textarea rows={2} value={dmNotes} onChange={(e) => setDmNotes(e.target.value)} maxLength={4000} />
			</Field>
			<div className="field">
				<span className="field-label">Ranks, and the standing each is reached at</span>
				<div className="fx-list">
					{ranks.map((r, i) => (
						<div className="fx-row" key={i}>
							<input value={r.name} onChange={(e) => setRank(i, { name: e.target.value })} maxLength={40} placeholder="Rank" aria-label="Rank name" />
							<input className="fx-num" type="number" min={-100} max={1000} value={r.at} onChange={(e) => setRank(i, { at: Math.floor(Number(e.target.value) || 0) })} aria-label="Standing needed" />
							<button className="ghost small" onClick={() => setRanks(ranks.filter((_, j) => j !== i))} aria-label="Remove rank">
								✕
							</button>
						</div>
					))}
					<button className="small" disabled={ranks.length >= 10} onClick={() => setRanks([...ranks, { name: "", at: (ranks[ranks.length - 1]?.at ?? 0) + 5 }])}>
						Add a rank
					</button>
				</div>
				<span className="field-hint">An activity on the Downtime page can ask for one of these ranks. Changing the order of ranks changes what those activities ask for.</span>
			</div>
			<label className="check">
				<input type="checkbox" checked={known} onChange={(e) => setKnown(e.target.checked)} />
				<span>The party has heard of it</span>
			</label>
			<ErrorLine error={act.error} />
			<div className="row">
				{f && (
					<button
						className="ghost small danger"
						disabled={act.busy}
						onClick={() => {
							if (window.confirm(`Remove ${f.name}? Everyone's standing with it goes too. Its people stay.`)) void act.run(async () => (await api("DELETE", `${base}/factions/${f.id}`), await props.onSaved()));
						}}
					>
						Remove
					</button>
				)}
				<span className="spacer" />
				<button onClick={props.onClose}>Cancel</button>
				<button className="primary" disabled={!name.trim() || act.busy} onClick={() => void save()}>
					Save
				</button>
			</div>
		</Modal>
	);
}

function ContactForm(props: { contact: ContactView | null; factionId: string | null; factions: FactionView[]; onClose: () => void; onSaved: () => Promise<void> }): ReactNode {
	const { base } = useCampaign();
	const p = props.contact;
	const act = useAction();
	const [name, setName] = useState(p?.name ?? "");
	const [role, setRole] = useState(p?.role ?? "");
	const [note, setNote] = useState(p?.note ?? "");
	const [dmNotes, setDmNotes] = useState(p?.dmNotes ?? "");
	const [factionId, setFactionId] = useState(props.factionId ?? "");
	const [known, setKnown] = useState(p?.known ?? false);
	const save = (): Promise<boolean> =>
		act.run(async () => {
			const body = { name, role, note, dmNotes, known, factionId: factionId || null };
			if (p) await api("PATCH", `${base}/contacts/${p.id}`, body);
			else await api("POST", `${base}/contacts`, body);
			await props.onSaved();
		});
	return (
		<Modal title={p ? `Edit ${p.name}` : "Add a person"} onClose={props.onClose}>
			<div className="two">
				<Field label="Name">
					<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
				</Field>
				<Field label="Who they are" hint="A few words: fence, guild warden">
					<input value={role} onChange={(e) => setRole(e.target.value)} maxLength={120} />
				</Field>
			</div>
			<Field label="Belongs to">
				<select value={factionId} onChange={(e) => setFactionId(e.target.value)}>
					<option value="">No faction</option>
					{props.factions.map((f) => (
						<option key={f.id} value={f.id}>
							{f.name}
						</option>
					))}
				</select>
			</Field>
			<Field label="What the party knows about them">
				<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
			</Field>
			<Field label="Your notes" hint="Only you see this.">
				<textarea rows={2} value={dmNotes} onChange={(e) => setDmNotes(e.target.value)} maxLength={4000} />
			</Field>
			<label className="check">
				<input type="checkbox" checked={known} onChange={(e) => setKnown(e.target.checked)} />
				<span>The party knows them</span>
			</label>
			<p className="muted small">Left unticked, they can be met through downtime: add “A contact” to an activity's result.</p>
			<ErrorLine error={act.error} />
			<div className="row">
				{p && (
					<button
						className="ghost small danger"
						disabled={act.busy}
						onClick={() => {
							if (window.confirm(`Remove ${p.name}?`)) void act.run(async () => (await api("DELETE", `${base}/contacts/${p.id}`), await props.onSaved()));
						}}
					>
						Remove
					</button>
				)}
				<span className="spacer" />
				<button onClick={props.onClose}>Cancel</button>
				<button className="primary" disabled={!name.trim() || act.busy} onClick={() => void save()}>
					Save
				</button>
			</div>
		</Modal>
	);
}
