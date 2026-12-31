// A place, as a card in the side panel, and the DM's form for writing one.

import { FACILITIES, facilityName } from "../../../shared/effects.ts";
import { type ReactNode, useState } from "react";
import { PLACE, PLACE_KINDS, PLACE_STAGES, type PlaceKind, type PlaceView } from "../../../shared/types.ts";
import { api, sendForm } from "../../../web/api.ts";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { Link } from "../../../web/router.tsx";
import { ErrorLine, Field, Modal, Prose, useAction } from "../../../web/ui.tsx";

export function Segmented(props: { options: readonly string[]; value: number; onChange: (i: number) => void; disabled?: boolean; label: string }): ReactNode {
	return (
		<div className="segmented" role="group" aria-label={props.label}>
			{props.options.map((o, i) => (
				<button key={o} className={i === props.value ? "on" : ""} disabled={props.disabled} onClick={() => props.onChange(i)}>
					{o}
				</button>
			))}
		</div>
	);
}

const kindName = (k: PlaceKind): string => PLACE_KINDS.find((x) => x.id === k)?.name ?? k;

export function PlaceCard(props: { place: PlaceView; onChanged: () => Promise<void>; onEdit: () => void; onNewMap: () => void; pinMapId?: string; isPartyHere?: boolean }): ReactNode {
	const { base, path, isDm } = useCampaign();
	const p = props.place;
	const act = useAction();
	const run = (fn: () => Promise<unknown>): void =>
		void act.run(async () => {
			await fn();
			await props.onChanged();
		});

	if (!isDm) {
		if (p.stage === PLACE.rumoured) {
			return (
				<div className="place-card rumour">
					<h4>
						<span className="place-icon">?</span> A rumour
					</h4>
					<Prose text={p.rumour || "Something is said to be here."} linkBase={`${path}/library`} />
				</div>
			);
		}
		return (
			<div className="place-card">
				<h4>
					<span className="place-icon">{p.icon || p.name.slice(0, 1).toUpperCase()}</span> {p.name}
					{p.stage === PLACE.cleared && <span className="chip">Cleared</span>}
				</h4>
				{p.artFileId && <img className="art" src={`${base}/files/${p.artFileId}`} alt="" />}
				{p.summary && <Prose text={p.summary} linkBase={`${path}/library`} />}
				{p.facilities && p.facilities.length > 0 && (
					<span className="chips" title="What the place offers for downtime">
						{p.facilities.map((f) => (
							<span className="chip" key={f}>
								{facilityName(f)}
							</span>
						))}
					</span>
				)}
				{p.childMapId && (
					<Link to={`${path}/map/${p.childMapId}`} className="button">
						Open its map →
					</Link>
				)}
			</div>
		);
	}

	return (
		<div className="place-card">
			<h4>
				<span className="place-icon">{p.icon || p.name.slice(0, 1).toUpperCase()}</span> {p.name} <span className="chip quiet">{kindName(p.kind)}</span>
			</h4>
			<Segmented label="What the party knows of it" options={PLACE_STAGES} value={p.stage} disabled={act.busy} onChange={(stage) => run(() => api("POST", `${base}/places/${p.id}/stage`, { stage }))} />
			{p.artFileId && <img className="art" src={`${base}/files/${p.artFileId}`} alt="" />}
			{p.rumour && (
				<div className="small rumour-line">
					<span className="muted">While a rumour:</span>
					<Prose text={p.rumour} linkBase={`${path}/library`} />
				</div>
			)}
			{p.summary && <Prose text={p.summary} linkBase={`${path}/library`} />}
			{p.dmNotes && <p className="dm-note">{p.dmNotes}</p>}
			<div className="row wrap">
				<button className="small" onClick={props.onEdit}>
					Edit
				</button>
				{p.childMapId ? (
					<Link to={`${path}/map/${p.childMapId}`} className="button small">
						Open its map →
					</Link>
				) : (
					<button className="small" onClick={props.onNewMap}>
						Give it a map
					</button>
				)}
				{props.pinMapId && !props.isPartyHere && (
					<button className="small" disabled={act.busy} onClick={() => run(() => api("POST", `${base}/maps/${props.pinMapId}/party`, { at: { placeId: p.id } }))}>
						Party is here
					</button>
				)}
				<button
					className="ghost small danger"
					disabled={act.busy}
					onClick={() => {
						if (window.confirm(`Delete ${p.name}?`)) run(() => api("DELETE", `${base}/places/${p.id}`));
					}}
				>
					Delete
				</button>
			</div>
			<ErrorLine error={act.error} />
		</div>
	);
}

// Plain symbols only: ones that some systems draw as colour emoji are left out.
const ICONS = ["", "⌂", "♜", "†", "‡", "♠", "♣", "♦", "✦", "★", "☉", "☾", "♛", "♞", "▲", "≈"];

export function PlaceForm(props: { mapId: string; at: { col: number; row: number } | { x: number; y: number }; place?: PlaceView; onClose: () => void; onDone: () => Promise<void> }): ReactNode {
	const { base } = useCampaign();
	const p = props.place;
	const [kind, setKind] = useState<PlaceKind>(p?.kind ?? "site");
	const [name, setName] = useState(p?.name ?? "");
	const [icon, setIcon] = useState(p?.icon ?? "");
	const [summary, setSummary] = useState(p?.rawSummary ?? p?.summary ?? "");
	const [rumour, setRumour] = useState(p?.rawRumour ?? p?.rumour ?? "");
	const [dmNotes, setDmNotes] = useState(p?.dmNotes ?? "");
	const [artFileId, setArtFileId] = useState<string | null>(p?.artFileId ?? null);
	const [facilities, setFacilities] = useState<string[]>(p?.facilities ?? []);
	const act = useAction();

	const uploadArt = (file: File | undefined): void => {
		if (!file) return;
		void act.run(async () => {
			const form = new FormData();
			form.set("file", file);
			form.set("purpose", "place-art");
			setArtFileId((await sendForm<{ id: string }>(`${base}/files`, form)).id);
		});
	};

	const save = (): void =>
		void act.run(async () => {
			const body = { kind, name, icon, summary, rumour, dmNotes, artFileId, facilities };
			if (p) await api("PATCH", `${base}/places/${p.id}`, body);
			else await api("POST", `${base}/maps/${props.mapId}/places`, { ...body, ...props.at });
			await props.onDone();
			props.onClose();
		});

	return (
		<Modal title={p ? `Edit ${p.name}` : "A new place"} onClose={props.onClose}>
			<Field label="What kind of place" hint={PLACE_KINDS.find((k) => k.id === kind)?.hint}>
				<select value={kind} onChange={(e) => setKind(e.target.value as PlaceKind)}>
					{PLACE_KINDS.map((k) => (
						<option key={k.id} value={k.id}>
							{k.name}
						</option>
					))}
				</select>
			</Field>
			<Field label="Name">
				<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
			</Field>
			<Field label="Mark on the map" hint="Leave empty to use the first letter of its name.">
				<div className="icon-picks">
					{ICONS.map((i) => (
						<button key={i || "none"} type="button" className={icon === i ? "on" : ""} onClick={() => setIcon(i)}>
							{i || "Aa"}
						</button>
					))}
				</div>
			</Field>
			<Field label="While it is only a rumour, players read" hint="They see a ? on the map and this line, but not the name.">
				<textarea rows={2} value={rumour} onChange={(e) => setRumour(e.target.value)} maxLength={2000} />
			</Field>
			<Field label="Once found, players read">
				<textarea rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={8000} />
			</Field>
			<Field label="What it offers for downtime" hint="Once the party has found the place and stands in its hex, activities that need these open up.">
				<span className="chips">
					{FACILITIES.map((f) => {
						const on = facilities.includes(f.id);
						return (
							<button key={f.id} type="button" className={on ? "chip on" : "chip"} aria-pressed={on} onClick={() => setFacilities(on ? facilities.filter((x) => x !== f.id) : [...facilities, f.id])}>
								{f.name}
							</button>
						);
					})}
				</span>
			</Field>
			<Field label="Your notes" hint="Never shown to players.">
				<textarea rows={3} value={dmNotes} onChange={(e) => setDmNotes(e.target.value)} maxLength={8000} />
			</Field>
			<Field label="Picture" hint="Shown to players once the place is found. Up to 5 MB.">
				<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => uploadArt(e.target.files?.[0])} />
			</Field>
			{artFileId && (
				<p>
					<img className="art" src={`${base}/files/${artFileId}`} alt="" />
					<button className="ghost small" onClick={() => setArtFileId(null)}>
						Remove picture
					</button>
				</p>
			)}
			<div className="row">
				<button className="primary" disabled={act.busy || !name.trim()} onClick={save}>
					{p ? "Save" : "Add place"}
				</button>
				<button className="ghost" onClick={props.onClose}>
					Cancel
				</button>
			</div>
			<ErrorLine error={act.error} />
		</Modal>
	);
}
