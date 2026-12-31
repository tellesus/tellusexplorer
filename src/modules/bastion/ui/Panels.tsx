// The panel beside the grounds: the selected facility, or the bastion as a whole.

import { type ReactNode, useEffect, useState } from "react";
import { api } from "../../../web/api.ts";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { hexLabel } from "../../map/ui/HexMap.tsx";
import { Link, navigate } from "../../../web/router.tsx";
import { ErrorLine, useAction } from "../../../web/ui.tsx";
import {
	BASIC_ENLARGE,
	BASIC_TYPES,
	type Bastion,
	type BastionView,
	MEMBERSHIPS,
	type Piece,
	SIDE,
	SOURCES,
	type Special,
	TRAITS,
	canOrder,
	configCount,
	defOf,
	hirelingCount,
	housingCap,
	optionsFor,
	pieces,
	specName,
	specSpace,
} from "../rules.ts";
import { type BastionState, fmt } from "./Builder.tsx";
import { OfferNotice, Ownership } from "./Handover.tsx";
import { Thumb } from "./Room.tsx";

/** A text box that makes its change when you leave it or press Enter, not on every key. */
function Commit(props: { value: string; onCommit: (v: string) => void; placeholder?: string; disabled?: boolean; area?: boolean; type?: string; label?: string }): ReactNode {
	const [v, setV] = useState(props.value);
	useEffect(() => setV(props.value), [props.value]);
	const done = (): void => {
		if (v !== props.value) props.onCommit(v);
	};
	return props.area ? (
		<textarea value={v} rows={4} placeholder={props.placeholder} disabled={props.disabled} aria-label={props.label} onChange={(e) => setV(e.target.value)} onBlur={done} />
	) : (
		<input value={v} type={props.type} placeholder={props.placeholder} disabled={props.disabled} aria-label={props.label} onChange={(e) => setV(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
	);
}

function Stepper(props: { value: number; min?: number; max: number; onChange: (n: number) => void; disabled?: boolean }): ReactNode {
	const min = props.min ?? 0;
	return (
		<span className="stepper">
			<button className="small" disabled={props.disabled || props.value <= min} onClick={() => props.onChange(props.value - 1)} aria-label="One fewer">
				−
			</button>
			<b>{props.value}</b>
			<span className="muted">/ {props.max}</span>
			<button className="small" disabled={props.disabled || props.value >= props.max} onClick={() => props.onChange(props.value + 1)} aria-label="One more">
				+
			</button>
		</span>
	);
}

export function FacilityPanel(props: { st: BastionState; b: Bastion; piece?: Piece; special?: Special; canEdit: boolean; onClose: () => void; onMove: (id: string) => void; onGone: () => void }): ReactNode {
	const { st, b, piece, special: s, canEdit } = props;
	const { isDm } = useCampaign();
	const [confirm, setConfirm] = useState(false);
	const [newName, setNewName] = useState("");
	const basic = piece?.basic;
	const id = s?.id ?? basic?.id ?? "";
	const def = s ? defOf(s) : undefined;
	const at = b.plan.placed[id];
	const name = s ? specName(s) : (piece?.name ?? "");
	const space = s ? specSpace(s) : basic!.space;
	const ro = !canEdit;
	const grow = basic ? BASIC_ENLARGE[basic.space] : undefined;

	return (
		<div className="b-panel">
			<header className="b-panel-head">
				<Thumb art={s ? s.key : (piece?.art ?? "")} space={space} name={name} className="big" />
				<div className="grow">
					<h3>{name}</h3>
					<div className="muted small">
						{def?.noMap ? "Takes up no room" : `${space} · ${SIDE[space]} × ${SIDE[space]} squares`}
						{def && ` · level ${def.level} · ${SOURCES[def.src] ?? def.src}`}
					</div>
					<div className="row wrap tight">
						{s?.order && (
							<span className="chip live">
								{s.order.order}: {s.order.daysLeft} of {s.order.total} days left
							</span>
						)}
						{s && s.offline > 0 && <span className="chip rumour-debunked">Out of use this turn</span>}
						{s?.haunted && <span className="chip secret">Haunted</span>}
						{basic?.build && (
							<span className="chip live">
								{basic.build.kind === "enlarge" ? "Enlarging" : "Being built"}: {basic.build.daysLeft} days left
							</span>
						)}
						{!def?.noMap && !at && <span className="chip rumour-debunked">In the yard</span>}
					</div>
				</div>
				<button className="ghost" onClick={props.onClose} aria-label="Close">
					✕
				</button>
			</header>

			{canEdit && (
				<div className="row wrap tight b-actions">
					{!def?.noMap && (
						<button className="small" onClick={() => props.onMove(id)}>
							{at ? "Move" : "Set down"}
						</button>
					)}
					{at && (
						<>
							<button className="small" onClick={() => st.act({ type: "place", id, ...at, r: (at.r + 1) % 4 })} title="Turn a quarter turn (R)">
								Turn
							</button>
							<button className="small" onClick={() => st.act({ type: "unplace", id })} title="Lift it off the plan; it waits in the yard (Delete)">
								To the yard
							</button>
						</>
					)}
					{s && def?.enlarge && !s.enlarged && (
						<button className="small" disabled={!isDm && b.gold < def.enlarge.cost} onClick={() => st.act({ type: "enlargeSpecial", id })} title={def.enlarge.text}>
							Enlarge to {def.enlarge.to} · {fmt(def.enlarge.cost)} GP
						</button>
					)}
					{basic && grow && !basic.build && (
						<button className="small" disabled={!isDm && b.gold < grow.cost} onClick={() => st.act({ type: "enlargeBasic", id })}>
							Enlarge to {grow.to} · {fmt(grow.cost)} GP · {grow.days} days
						</button>
					)}
					<span className="spacer" />
					{confirm ? (
						<>
							<button className="small danger" onClick={() => !st.act(s ? { type: "removeSpecial", id } : { type: "removeBasic", id }) && props.onGone()}>
								Yes, tear it down
							</button>
							<button className="small ghost" onClick={() => setConfirm(false)}>
								Keep it
							</button>
						</>
					) : (
						<button className="small ghost danger" onClick={() => setConfirm(true)}>
							Tear down
						</button>
					)}
				</div>
			)}

			<div className="b-panel-body">
				{def && <p className="b-desc">{def.desc}</p>}
				{def?.passives.map((p) => (
					<p key={p.name} className="small">
						<b>{p.name}.</b> {p.text}
					</p>
				))}

				{(canEdit || (s ? s.label : basic?.label)) && (
					<label className="field">
						<span className="field-label">Its own name</span>
						<Commit value={(s ? s.label : basic?.label) ?? ""} disabled={ro} placeholder={s ? def?.name : basic?.type} onCommit={(label) => st.act(s ? { type: "special", id, label } : { type: "basic", id, label })} />
					</label>
				)}

				{basic && canEdit && (
					<label className="field">
						<span className="field-label">Used as</span>
						<select value={basic.type} onChange={(e) => st.act({ type: "basic", id, kind: e.target.value })}>
							{BASIC_TYPES.map((t) => (
								<option key={t}>{t}</option>
							))}
						</select>
					</label>
				)}

				{s &&
					def?.config?.map((c) => (
						<div className="field" key={c.k}>
							<span className="field-label">{c.label}</span>
							<div className="stack">
								{Array.from({ length: configCount(s, c) }, (_, i) => (
									<select key={i} disabled={ro} value={s.config[c.k]?.[i] ?? ""} onChange={(e) => st.act({ type: "config", id, k: c.k, i, value: e.target.value })}>
										<option value="">Choose…</option>
										{c.choices.map((ch) => (
											<option key={ch}>{ch}</option>
										))}
									</select>
								))}
							</div>
						</div>
					))}

				{s && housingCap(s) > 0 && (
					<div className="field">
						<span className="field-label">Bastion defenders housed here</span>
						<Stepper value={s.defenders ?? 0} max={housingCap(s)} disabled={ro} onChange={(n) => st.act({ type: "special", id, defenders: n })} />
					</div>
				)}
				{s && def?.lieutenants && (
					<div className="field">
						<span className="field-label">Lieutenants</span>
						<Stepper value={s.lieutenants ?? 2} max={10} disabled={ro} onChange={(n) => st.act({ type: "special", id, lieutenants: n })} />
					</div>
				)}
				{s?.key === "armory" && (
					<label className="check">
						<input type="checkbox" checked={!!s.stocked} disabled={ro} onChange={(e) => st.act({ type: "special", id, stocked: e.target.checked })} /> Stocked with arms and armour
					</label>
				)}
				{s && isDm && canEdit && !def?.alwaysHaunted && (
					<label className="check">
						<input type="checkbox" checked={s.haunted} onChange={(e) => st.act({ type: "special", id, haunted: e.target.checked })} /> Haunted <span className="muted small">(DM)</span>
					</label>
				)}

				{s && def?.occupantKind && (
					<div className="field">
						<span className="field-label">Who lives here</span>
						{(s.occupants ?? []).length === 0 && <div className="muted small">Nobody yet.</div>}
						{(s.occupants ?? []).map((o) => (
							<div className="row tight" key={o.id}>
								<span className="grow">
									{o.name}
									{o.size ? <span className="muted small"> · {o.size}</span> : null}
								</span>
								{def.occupantKind !== "animal" && (
									<label className="small muted" title="Counts among the bastion's defenders">
										<input type="checkbox" disabled={ro} checked={o.defender !== false} onChange={(e) => st.act({ type: "occupantDefender", id, oid: o.id, on: e.target.checked })} /> defends
									</label>
								)}
								{canEdit && (
									<button className="small ghost" onClick={() => st.act({ type: "rmOccupant", id, oid: o.id })} aria-label={`Remove ${o.name}`}>
										✕
									</button>
								)}
							</div>
						))}
						{canEdit && (
							<form
								className="row tight"
								onSubmit={(e) => {
									e.preventDefault();
									if (!st.act({ type: "addOccupant", id, name: newName })) setNewName("");
								}}
							>
								<input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={`Add a ${def.occupantKind}`} />
								<button className="small" disabled={!newName.trim()}>
									Add
								</button>
							</form>
						)}
					</div>
				)}

				{s && hirelingCount(s) > 0 && (
					<div className="field">
						<span className="field-label">Hirelings ({hirelingCount(s)})</span>
						<div className="stack">
							{Array.from({ length: hirelingCount(s) }, (_, i) => (
								<Commit key={i} value={s.hirelings[i] ?? ""} disabled={ro} placeholder={`Hireling ${i + 1}: a name, a word about them`} onCommit={(v) => st.act({ type: "hireling", id, i, name: v })} />
							))}
						</div>
					</div>
				)}

				{s && def && def.options.length > 0 && (
					<div className="field">
						<span className="field-label">Orders it can be given on a bastion turn</span>
						{s.order && canEdit && (
							<div className="row tight">
								<span className="grow small">
									Working on: <b>{s.order.name}</b>
									{s.order.what ? ` (${s.order.what})` : ""}
								</span>
								<button className="small ghost danger" onClick={() => st.act({ type: "cancelOrder", id })}>
									Cancel it
								</button>
							</div>
						)}
						{optionsFor(b, s).map((o) => (
							<details key={o.i} className={`b-order${o.locked ? " locked" : ""}`}>
								<summary>
									<span className="chip quiet">{o.order}</span> {o.name}
									<span className="muted small">
										{" "}
										· {o.days} days{o.cost ? ` · ${fmt(o.cost)} GP` : ""}
										{o.locked ? ` · ${o.locked}` : ""}
									</span>
								</summary>
								<p className="small">{o.text}</p>
							</details>
						))}
						{canOrder(b, s) === "" && canEdit && <p className="muted small">Give the order when you take the bastion's turn.</p>}
					</div>
				)}
			</div>
		</div>
	);
}

export function OverviewPanel(props: { st: BastionState; b: Bastion; view: BastionView; onSelect: (id: string) => void }): ReactNode {
	const { st, b, view } = props;
	const { isDm, path } = useCampaign();
	const canEdit = view.canEdit;
	const action = useAction();
	const [note, setNote] = useState("");
	const [pitch, setPitch] = useState(view.pitch);
	const [amount, setAmount] = useState("");
	const [why, setWhy] = useState("");
	const [logLine, setLogLine] = useState("");
	const [gone, setGone] = useState(false);
	const all = pieces(b);
	const placed = (id: string): boolean => !!b.plan.placed[id];

	const review = (decision: "approve" | "return"): Promise<boolean> =>
		action.run(async () => {
			await api("POST", `${st.url}/review`, { decision, note });
			await st.reload();
		});
	const savePitch = (resubmit: boolean): Promise<boolean> =>
		action.run(async () => {
			await api("PATCH", st.url, { pitch, resubmit });
			await st.reload();
		});
	const gold = (sign: 1 | -1): void => {
		const n = Math.abs(Math.round(Number(amount)));
		if (!n) return;
		if (!st.act({ type: "gold", amount: sign * n, why })) {
			setAmount("");
			setWhy("");
		}
	};

	return (
		<div className="b-panel">
			<div className="b-panel-body">
				<OfferNotice st={st} view={view} />
				{view.status !== "approved" && (
					<section className={`b-proposal ${view.status}`}>
						<h3>{view.status === "proposed" ? "A proposal, waiting for the DM" : "Sent back by the DM"}</h3>
						{view.dmNote && (
							<p className="small">
								<b>The DM says:</b> {view.dmNote}
							</p>
						)}
						{canEdit && !isDm && (
							<>
								<p className="muted small">Build and lay it out as you mean it to be. It takes no turns, and the rest of the party cannot see it, until the DM approves it.</p>
								<textarea rows={4} value={pitch} onChange={(e) => setPitch(e.target.value)} placeholder="Tell the DM what this place is, where it stands and how you came by it." />
								<div className="row tight">
									<button className="small" disabled={action.busy || pitch === view.pitch} onClick={() => void savePitch(false)}>
										Save the pitch
									</button>
									{view.status === "returned" && (
										<button className="small primary" disabled={action.busy} onClick={() => void savePitch(true)}>
											Send it back to the DM
										</button>
									)}
								</div>
							</>
						)}
						{isDm && (
							<>
								{view.pitch ? <p className="pre small">{view.pitch}</p> : <p className="muted small">No pitch was written.</p>}
								<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="A word for the player (optional)" />
								<div className="row tight">
									<button className="small primary" disabled={action.busy} onClick={() => void review("approve")}>
										Approve
									</button>
									{view.status === "proposed" && (
										<button className="small" disabled={action.busy} onClick={() => void review("return")}>
											Send it back
										</button>
									)}
								</div>
							</>
						)}
						<ErrorLine error={action.error} />
					</section>
				)}
				{view.status === "approved" && view.pitch && (
					<details>
						<summary>About {view.name}</summary>
						<p className="pre small">{view.pitch}</p>
					</details>
				)}

				<section>
					<h4>On the map</h4>
					{view.at ? (
						<div className="row tight wrap">
							<Link to={`${path}/map/${view.at.mapId}?hex=${view.at.col},${view.at.row}`} className="button small" title="Show it on the map">
								{view.at.mapName} · hex {hexLabel(view.at.col, view.at.row)}
							</Link>
							{canEdit && (
								<button
									className="small ghost"
									disabled={action.busy}
									onClick={() =>
										void action.run(async () => {
											await api("POST", `${st.url}/site`, { at: null });
											await st.reload();
										})
									}
								>
									Take it off the map
								</button>
							)}
						</div>
					) : canEdit ? (
						<p className="muted small">
							Not marked yet. Open <Link to={`${path}/map`}>the map</Link>, select the hex it stands in, and choose “Put it here”.
						</p>
					) : (
						<p className="muted small">Not marked on the map.</p>
					)}
				</section>

				<section>
					<h4>Facilities</h4>
					<div className="b-list">
						{b.specials.map((s) => {
							const d = defOf(s);
							return (
								<button key={s.id} className="b-item" onClick={() => props.onSelect(s.id)}>
									<Thumb art={s.key} space={specSpace(s)} name={d.name} />
									<span className="grow">
										{specName(s)}
										<small>
											{s.order ? `${s.order.order}: ${s.order.daysLeft} d left` : s.offline > 0 ? "Out of use this turn" : d.options.length ? "Ready for orders" : "No orders"}
											{!d.noMap && !placed(s.id) ? " · in the yard" : ""}
										</small>
									</span>
								</button>
							);
						})}
						{all
							.filter((p) => p.basic)
							.map((p) => (
								<button key={p.id} className="b-item" onClick={() => props.onSelect(p.id)}>
									<Thumb art={p.art} space={p.space} name={p.name} />
									<span className="grow">
										{p.name}
										<small>
											{p.space} room{p.basic!.build ? ` · ${p.basic!.build.kind === "enlarge" ? "enlarging" : "building"}, ${p.basic!.build.daysLeft} d left` : ""}
											{!placed(p.id) ? " · in the yard" : ""}
										</small>
									</span>
								</button>
							))}
					</div>
					{canEdit && b.specials.length === 0 && <p className="muted small">Pick a facility from the bar below, then click the grounds to set it down. It snaps to the 5-foot grid.</p>}
				</section>

				{canEdit && (
					<section>
						<h4>Treasury · {fmt(b.gold)} GP</h4>
						<div className="row tight">
							<input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="GP" aria-label="How much gold" style={{ maxWidth: 90 }} />
							<input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="What for" aria-label="What for" />
						</div>
						<div className="row tight">
							<button className="small" disabled={!Number(amount)} onClick={() => gold(1)}>
								Pay in
							</button>
							<button className="small" disabled={!Number(amount)} onClick={() => gold(-1)}>
								Take out
							</button>
						</div>
					</section>
				)}

				{(b.inventory.length > 0 || b.effects.length > 0) && (
					<section>
						<h4>Stores and effects</h4>
						{b.inventory.map((i) => (
							<div className="row tight" key={i.id}>
								<span className="grow small">{i.text}</span>
								{canEdit && (
									<button className="small ghost" onClick={() => st.act({ type: "rmItem", id: i.id })} title="Used or taken">
										✕
									</button>
								)}
							</div>
						))}
						{b.effects.map((e) => (
							<div className="row tight" key={e.id}>
								<span className="grow small">
									<span className="chip quiet">until turn {e.expires}</span> {e.text}
								</span>
								{canEdit && (
									<button className="small ghost" onClick={() => st.act({ type: "rmEffect", id: e.id })}>
										✕
									</button>
								)}
							</div>
						))}
					</section>
				)}

				<details>
					<summary>The character</summary>
					<label className="field">
						<span className="field-label">Whose bastion</span>
						<Commit value={b.character} disabled={!canEdit} placeholder="Character name" onCommit={(character) => st.act({ type: "set", character })} />
					</label>
					<div className="field">
						<span className="field-label">Character level (sets how many special facilities fit)</span>
						<Stepper value={b.level} min={1} max={20} disabled={!canEdit} onChange={(level) => st.act({ type: "set", level })} />
					</div>
					<div className="field">
						<span className="field-label">What the character can do (some facilities need these)</span>
						{Object.entries(TRAITS).map(([k, text]) => (
							<label className="check small" key={k}>
								<input type="checkbox" disabled={!canEdit} checked={!!b.traits[k]} onChange={(e) => st.act({ type: "trait", k, on: e.target.checked })} /> {text}
							</label>
						))}
					</div>
					<div className="field">
						<span className="field-label">Groups the character belongs to</span>
						{Object.entries(MEMBERSHIPS).map(([k, text]) => (
							<label className="check small" key={k}>
								<input type="checkbox" disabled={!canEdit} checked={b.memberships.includes(k)} onChange={(e) => st.act({ type: "membership", k, on: e.target.checked })} /> {text}
							</label>
						))}
					</div>
				</details>

				{canEdit && (
					<details>
						<summary>Notes and settings</summary>
						<label className="field">
							<span className="field-label">Bastion's name</span>
							<Commit value={b.name} onCommit={(name) => st.act({ type: "set", name })} />
						</label>
						<label className="field">
							<span className="field-label">Private notes (you and the DM)</span>
							<Commit area value={b.notes} onCommit={(notes) => st.act({ type: "set", notes })} />
						</label>
						<div className="field">
							<span className="field-label">Days in a bastion turn</span>
							<Stepper value={b.settings.turnDays} min={1} max={60} onChange={(turnDays) => st.act({ type: "set", turnDays })} />
						</div>
						{isDm && (
							<label className="check">
								<input type="checkbox" checked={b.settings.haunted} onChange={(e) => st.act({ type: "set", haunted: e.target.checked })} /> This bastion is haunted <span className="muted small">(DM)</span>
							</label>
						)}
						{(isDm || view.status !== "approved") &&
							(gone ? (
								<div className="row tight">
									<button
										className="small danger"
										onClick={() =>
											void action.run(async () => {
												await api("DELETE", st.url);
												navigate(`${path}/bastions`);
											})
										}
									>
										Yes, remove {view.name} for good
									</button>
									<button className="small ghost" onClick={() => setGone(false)}>
										Keep it
									</button>
								</div>
							) : (
								<button className="small ghost danger" onClick={() => setGone(true)}>
									{view.status === "approved" ? "Remove this bastion" : "Withdraw this proposal"}
								</button>
							))}
						<ErrorLine error={action.error} />
					</details>
				)}

				<Ownership st={st} view={view} />

				<details open>
					<summary>Ledger</summary>
					{canEdit && (
						<form
							className="row tight"
							onSubmit={(e) => {
								e.preventDefault();
								if (!st.act({ type: "note", text: logLine })) setLogLine("");
							}}
						>
							<input value={logLine} onChange={(e) => setLogLine(e.target.value)} placeholder="Write a line in the ledger" />
							<button className="small" disabled={!logLine.trim()}>
								Add
							</button>
						</form>
					)}
					<ol className="b-log">
						{[...b.log].reverse().slice(0, 40).map((l, i) => (
							<li key={i} className={`k-${l.k}`}>
								<span className="muted">
									T{l.t} · d{l.d}
								</span>{" "}
								{l.m}
							</li>
						))}
						{b.log.length === 0 && <li className="muted">Nothing has happened here yet.</li>}
					</ol>
				</details>

				{canEdit && (
					<p className="muted small b-keys">
						Drag a facility to move it · <kbd>R</kbd> turn · <kbd>Del</kbd> to the yard · arrows nudge · wheel zooms
					</p>
				)}
			</div>
		</div>
	);
}
