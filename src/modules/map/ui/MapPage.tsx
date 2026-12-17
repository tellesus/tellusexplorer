// The Map tab: one map at a time, with a toolbar, the map itself, and a side panel
// for whatever is selected. The DM's brushes and editors appear only for the DM.

import { type ReactNode, useEffect, useRef, useState } from "react";
import { HexMap, type Pending, boundsOf, hexLabel } from "./HexMap.tsx";
import { MapPictureModal } from "./MapPicture.tsx";
import { PinMap, pinSize } from "./PinMap.tsx";
import { PlaceCard, PlaceForm, Segmented } from "./Places.tsx";
import { usePanZoom } from "./usePanZoom.ts";
import { type Cell, cellKey, pixelToHex } from "../../../shared/hex.ts";
import { HEX, HEX_STAGES, type MapSummary, type MapView, PLACE, type PlaceView, TERRAINS, terrainById } from "../../../shared/types.ts";
import { api, sendForm, useLoad } from "../../../web/api.ts";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { Link, navigate } from "../../../web/router.tsx";
import { Empty, ErrorLine, Field, Modal, Prose, useAction } from "../../../web/ui.tsx";

type Mode = "select" | "paint" | "reveal" | "party";

export function MapPage(props: { mapId?: string }): ReactNode {
	const { base, isDm } = useCampaign();
	const list = useLoad<{ maps: MapSummary[] }>(`${base}/maps`);
	const [creating, setCreating] = useState(false);
	if (!list.data) return <div className="pad muted">{list.error ? list.error.message : "Unrolling the map…"}</div>;
	const maps = list.data.maps;
	const current = props.mapId ?? maps.find((m) => !m.parent)?.id ?? maps[0]?.id;
	if (!current) {
		return (
			<div className="pad narrow-block">
				<Empty>{isDm ? "This campaign has no map yet. Make its first one: usually the world or region the party will explore." : "There is no map yet. Your DM will reveal one soon."}</Empty>
				{isDm && (
					<button className="primary" onClick={() => setCreating(true)}>
						Make the first map
					</button>
				)}
				{creating && <NewMapModal onClose={() => setCreating(false)} onDone={list.reload} />}
			</div>
		);
	}
	return <MapScreen key={current} mapId={current} maps={maps} reloadList={list.reload} />;
}

function MapScreen(props: { mapId: string; maps: MapSummary[]; reloadList: () => Promise<void> }): ReactNode {
	const { base, path } = useCampaign();
	const map = useLoad<MapView>(`${base}/maps/${props.mapId}`);
	if (!map.data) {
		return (
			<div className="pad narrow-block">
				{map.loading ? (
					<p className="muted">Unrolling the map…</p>
				) : (
					<>
						<Empty>That map is not open to you.</Empty>
						<Link to={`${path}/map`} className="button">
							Back to the map
						</Link>
					</>
				)}
			</div>
		);
	}
	const reload = async (): Promise<void> => {
		await Promise.all([map.reload(), props.reloadList()]);
	};
	return <MapCanvas map={map.data} maps={props.maps} reload={reload} />;
}

function MapCanvas(props: { map: MapView; maps: MapSummary[]; reload: () => Promise<void> }): ReactNode {
	const { map, reload } = props;
	const { base, path, isDm } = useCampaign();
	const hex = map.kind === "hex";
	const [mode, setMode] = useState<Mode>("select");
	const [terrain, setTerrain] = useState("plains");
	const [stage, setStage] = useState<number>(HEX.visited);
	const [selected, setSelected] = useState<Cell | null>(null);
	const [selectedPlace, setSelectedPlace] = useState<string | null>(null);
	const [pending, setPending] = useState<Map<string, Pending>>(new Map());
	const pendingRef = useRef(pending);
	const lastStroke = useRef<{ x: number; y: number } | null>(null);
	const [dialog, setDialog] = useState<null | { kind: "picture" } | { kind: "settings" } | { kind: "newmap"; parentPlaceId?: string } | { kind: "place"; at: Cell | { x: number; y: number }; place?: PlaceView }>(null);
	const act = useAction();
	const brushing = isDm && hex && (mode === "paint" || mode === "reveal");
	const live = useRef({ mode, terrain, stage, brushing });
	live.current = { mode, terrain, stage, brushing };

	// A preview as a player has no brushes.
	useEffect(() => {
		if (!isDm) setMode("select");
	}, [isDm]);

	const inMap = (c: Cell): boolean => !!map.cols && !!map.rows && c.col >= 0 && c.row >= 0 && c.col < map.cols && c.row < map.rows;

	const commit = async (): Promise<void> => {
		const entries = [...pendingRef.current];
		if (entries.length === 0) return;
		const cells = entries.map(([k]) => {
			const [col, row] = k.split(",").map(Number);
			return { col: col!, row: row! };
		});
		await act.run(async () => {
			if (live.current.mode === "paint") await api("PUT", `${base}/maps/${map.id}/hexes`, { hexes: cells.map((c) => ({ ...c, terrain: live.current.terrain })) });
			else await api("POST", `${base}/maps/${map.id}/reveal`, { cells, stage: live.current.stage });
			await reload();
		});
		pendingRef.current = new Map();
		setPending(pendingRef.current);
	};

	const bounds = hex ? boundsOf(map, isDm) : { x: 0, y: 0, ...pinSize(map) };
	const pz = usePanZoom(bounds, `${map.id}:${isDm}:${map.cols}x${map.rows}:${map.orientation}:${map.grid.size}:${map.image?.w}`, {
		canPan: () => !live.current.brushing,
		onStroke: (world, phase) => {
			if (phase === "end") {
				lastStroke.current = null;
				void commit();
				return;
			}
			// A fast drag reports only a few points, so walk the line between them
			// and brush every hex it crosses.
			const from = phase === "move" && lastStroke.current ? lastStroke.current : world;
			lastStroke.current = world;
			const steps = Math.max(1, Math.ceil(Math.hypot(world.x - from.x, world.y - from.y) / (map.grid.size / 2)));
			let next: Map<string, Pending> | null = null;
			for (let i = 0; i <= steps; i++) {
				const t = i / steps;
				const c = pixelToHex(from.x + (world.x - from.x) * t, from.y + (world.y - from.y) * t, map.orientation, map.grid);
				const k = cellKey(c.col, c.row);
				if (!inMap(c) || (next ?? pendingRef.current).has(k)) continue;
				next ??= new Map(pendingRef.current);
				next.set(k, live.current.mode === "paint" ? { terrain: live.current.terrain } : { stage: live.current.stage });
			}
			if (next) {
				pendingRef.current = next;
				setPending(next);
			}
		},
	});

	const pick = (col: number, row: number): void => {
		if (brushing) return;
		if (isDm && mode === "party") {
			void act.run(async () => {
				await api("POST", `${base}/maps/${map.id}/party`, { at: { col, row }, reveal: true });
				await reload();
			});
			setMode("select");
		}
		setSelected({ col, row });
	};

	const parentMap = map.parent ? props.maps.find((m) => m.id === map.parent!.mapId) : null;
	const selectedHex = selected ? (map.hexes.find((h) => h.col === selected.col && h.row === selected.row) ?? null) : null;
	const place = selectedPlace ? (map.places.find((p) => p.id === selectedPlace) ?? null) : null;

	return (
		<div className="map-layout">
			<div className="map-main">
				<div className="map-bar">
					{map.parent && (
						<Link to={`${path}/map/${map.parent.mapId}`} className="button small" title={`Back to ${parentMap?.name ?? "the map outside"}`}>
							← {parentMap?.name ?? "Out"}
						</Link>
					)}
					{props.maps.length > 1 ? (
						<select className="map-pick" value={map.id} onChange={(e) => navigate(`${path}/map/${e.target.value}`)} aria-label="Map">
							{props.maps.map((m) => (
								<option key={m.id} value={m.id}>
									{m.parent ? `   ${m.parent.placeName}: ${m.name}` : m.name}
								</option>
							))}
						</select>
					) : (
						<strong className="map-title">{map.name}</strong>
					)}
					{isDm && hex && (
						<div className="tools" role="toolbar" aria-label="DM tools">
							<button className={mode === "select" ? "on" : ""} onClick={() => setMode("select")} title="Click a hex to read or edit it">
								Select
							</button>
							<button className={mode === "paint" ? "on" : ""} onClick={() => setMode("paint")} title="Click or drag across hexes to set their terrain">
								Paint
							</button>
							<button className={mode === "reveal" ? "on" : ""} onClick={() => setMode("reveal")} title="Click or drag across hexes to set what the party knows">
								Reveal
							</button>
							<button className={mode === "party" ? "on" : ""} onClick={() => setMode("party")} title="Click the hex the party has arrived in">
								Move party
							</button>
						</div>
					)}
					<span className="spacer" />
					<div className="zoom">
						<button onClick={() => pz.zoomBy(1.3)} aria-label="Zoom in">
							+
						</button>
						<button onClick={() => pz.zoomBy(1 / 1.3)} aria-label="Zoom out">
							−
						</button>
						<button onClick={pz.fit} title="Show the whole map">
							Fit
						</button>
					</div>
				</div>
				{isDm && hex && mode === "paint" && (
					<div className="brush-bar">
						{TERRAINS.map((t) => (
							<button key={t.id} className={`swatch${terrain === t.id ? " on" : ""}`} onClick={() => setTerrain(t.id)} title={t.name}>
								<span style={{ background: t.color }}>{t.glyph}</span>
								{t.name}
							</button>
						))}
					</div>
				)}
				{isDm && hex && mode === "reveal" && (
					<div className="brush-bar">
						<span className="muted small">Set hexes to:</span>
						<Segmented label="Stage to brush on" options={HEX_STAGES} value={stage} onChange={setStage} />
						<span className="muted small">Drag with the right mouse button to move the map.</span>
					</div>
				)}
				{isDm && hex && mode === "party" && <div className="brush-bar muted small">Click the hex the party has arrived in. It becomes Visited, and the hexes around it come into sight.</div>}
				<div className="map-stage">
					{hex ? (
						<HexMap map={map} isDm={isDm} base={base} pz={pz} selected={selected} pending={pending} brushing={brushing} onPick={pick} />
					) : (
						<PinMap
							map={map}
							isDm={isDm}
							base={base}
							pz={pz}
							selectedId={selectedPlace}
							draft={null}
							onPickPlace={setSelectedPlace}
							onPickEmpty={(x, y) => {
								setSelectedPlace(null);
								if (isDm) setDialog({ kind: "place", at: { x, y } });
							}}
						/>
					)}
					{!isDm && hex && map.hexes.length === 0 && <div className="map-empty">Nothing of this map has been revealed yet.</div>}
					{act.error && <div className="map-error">{act.error}</div>}
				</div>
			</div>

			<aside className="side">
				{hex && selected ? (
					<HexPanel
						map={map}
						cell={selected}
						hex={selectedHex}
						reload={reload}
						onClose={() => setSelected(null)}
						onAddPlace={() => setDialog({ kind: "place", at: selected })}
						onEditPlace={(p) => setDialog({ kind: "place", at: selected, place: p })}
						onNewMap={(p) => setDialog({ kind: "newmap", parentPlaceId: p.id })}
					/>
				) : !hex && place ? (
					<div className="panel">
						<div className="panel-head">
							<h3>{place.stage === PLACE.rumoured && !isDm ? "A rumour" : place.name}</h3>
							<button className="ghost" onClick={() => setSelectedPlace(null)} aria-label="Close">
								✕
							</button>
						</div>
						<PlaceCard
							place={place}
							onChanged={reload}
							onEdit={() => setDialog({ kind: "place", at: { x: place.x ?? 0.5, y: place.y ?? 0.5 }, place })}
							onNewMap={() => setDialog({ kind: "newmap", parentPlaceId: place.id })}
							pinMapId={map.id}
							isPartyHere={map.party?.placeId === place.id}
						/>
					</div>
				) : (
					<MapInfo map={map} onPlace={(p) => (p.col !== null && p.row !== null ? setSelected({ col: p.col, row: p.row }) : setSelectedPlace(p.id))} onDialog={(kind) => setDialog({ kind })} reload={reload} />
				)}
			</aside>

			{dialog?.kind === "picture" && <MapPictureModal map={map} base={base} onClose={() => setDialog(null)} onDone={reload} />}
			{dialog?.kind === "settings" && <MapSettingsModal map={map} onClose={() => setDialog(null)} onDone={reload} />}
			{dialog?.kind === "newmap" && <NewMapModal parentPlaceId={dialog.parentPlaceId} onClose={() => setDialog(null)} onDone={reload} />}
			{dialog?.kind === "place" && <PlaceForm mapId={map.id} at={dialog.at} place={dialog.place} onClose={() => setDialog(null)} onDone={reload} />}
		</div>
	);
}

// ---------- side panel: the map as a whole ----------

function MapInfo(props: { map: MapView; onPlace: (p: PlaceView) => void; onDialog: (kind: "picture" | "settings" | "newmap") => void; reload: () => Promise<void> }): ReactNode {
	const { map } = props;
	const { base, path, isDm } = useCampaign();
	const act = useAction();
	const hex = map.kind === "hex";
	const known = map.places.filter((p) => isDm || p.stage >= PLACE.found);
	const counts = [0, 0, 0, 0, 0];
	for (const h of map.hexes) counts[h.stage] = (counts[h.stage] ?? 0) + 1;
	return (
		<div className="panel">
			<div className="panel-head">
				<h3>{map.name}</h3>
			</div>
			{hex && !isDm && (
				<p className="muted small">
					{counts[3]! + counts[4]! === 1 ? "1 hex" : `${counts[3]! + counts[4]!} hexes`} visited, {counts[2]} sighted, {counts[1]} rumoured. Select a hex to read about it.
				</p>
			)}
			{hex && isDm && (
				<p className="muted small">
					{map.cols} × {map.rows} hexes. The party knows {map.hexes.filter((h) => h.stage > 0).length} of them. Dimmed hexes are ones the party has not seen; use View as to check.
				</p>
			)}
			{!hex && isDm && <p className="muted small">Click anywhere on the picture to mark a place there.</p>}
			{known.length > 0 && (
				<>
					<h4>Places</h4>
					<ul className="place-list">
						{known.map((p) => (
							<li key={p.id}>
								<button className="linklike" onClick={() => props.onPlace(p)}>
									<span className="place-icon">{p.icon || p.name.slice(0, 1).toUpperCase()}</span> {p.name}
								</button>
								{isDm && p.stage === PLACE.hidden && <span className="chip quiet">Hidden</span>}
								{isDm && p.stage === PLACE.rumoured && <span className="chip quiet">Rumoured</span>}
								{p.stage === PLACE.cleared && <span className="chip quiet">Cleared</span>}
							</li>
						))}
					</ul>
				</>
			)}
			{isDm && (
				<>
					<h4>This map</h4>
					<div className="stack">
						<button onClick={() => props.onDialog("settings")}>Name{hex ? " and size" : " and picture"}</button>
						{hex && <button onClick={() => props.onDialog("picture")}>{map.image ? "Change or re-align the picture" : "Put your own picture under the hexes"}</button>}
						{map.party && (
							<button
								disabled={act.busy}
								onClick={() =>
									void act.run(async () => {
										await api("POST", `${base}/maps/${map.id}/party`, { at: null });
										await props.reload();
									})
								}
							>
								Take the party marker off this map
							</button>
						)}
						<button onClick={() => props.onDialog("newmap")}>Make another top-level map</button>
						<button
							className="ghost danger"
							disabled={act.busy}
							onClick={() => {
								if (!window.confirm(`Delete the map "${map.name}" and everything on it? This cannot be undone.`)) return;
								void act.run(async () => {
									await api("DELETE", `${base}/maps/${map.id}`);
									navigate(map.parent ? `${path}/map/${map.parent.mapId}` : `${path}/map`);
									await props.reload();
								});
							}}
						>
							Delete this map
						</button>
					</div>
					<ErrorLine error={act.error} />
				</>
			)}
		</div>
	);
}

// ---------- side panel: one hex ----------

function HexPanel(props: {
	map: MapView;
	cell: Cell;
	hex: MapView["hexes"][number] | null;
	reload: () => Promise<void>;
	onClose: () => void;
	onAddPlace: () => void;
	onEditPlace: (p: PlaceView) => void;
	onNewMap: (p: PlaceView) => void;
}): ReactNode {
	const { map, cell, hex } = props;
	const { base, path, isDm, realDm, campaign } = useCampaign();
	const act = useAction();
	const key = cellKey(cell.col, cell.row);
	const [name, setName] = useState(hex?.name ?? "");
	const [terrain, setTerrain] = useState(hex?.terrain ?? "unknown");
	const typed = hex?.rawText ?? hex?.text ?? "";
	const [text, setText] = useState(typed);
	const [dmNotes, setDmNotes] = useState(hex?.dmNotes ?? "");
	const [note, setNote] = useState("");
	const [notePrivate, setNotePrivate] = useState(false);
	// Load the form afresh when another hex is selected or the map is re-read.
	useEffect(() => {
		setName(hex?.name ?? "");
		setTerrain(hex?.terrain ?? "unknown");
		setText(typed);
		setDmNotes(hex?.dmNotes ?? "");
	}, [key, hex?.name, hex?.terrain, typed, hex?.dmNotes]);

	const places = map.places.filter((p) => p.col === cell.col && p.row === cell.row);
	const notes = map.notes.filter((n) => n.col === cell.col && n.row === cell.row);
	const stage = hex?.stage ?? 0;
	const partyHere = map.party?.col === cell.col && map.party?.row === cell.row;
	const dirty = name !== (hex?.name ?? "") || terrain !== (hex?.terrain ?? "unknown") || text !== typed || dmNotes !== (hex?.dmNotes ?? "");
	const run = (fn: () => Promise<unknown>): void =>
		void act.run(async () => {
			await fn();
			await props.reload();
		});
	// A DM previewing as a player is only looking.
	const canWrite = campaign.role !== "spectator" && realDm === isDm;

	return (
		<div className="panel">
			<div className="panel-head">
				<h3>
					{hex?.name || (hex || isDm ? `Hex ${hexLabel(cell.col, cell.row)}` : "Unknown ground")}
					{hex?.name && <span className="muted small"> {hexLabel(cell.col, cell.row)}</span>}
				</h3>
				<button className="ghost" onClick={props.onClose} aria-label="Close">
					✕
				</button>
			</div>

			{!isDm && !hex && <p className="muted">Nobody in the party has seen this far.</p>}
			{!isDm && hex && (
				<>
					<p className="chips">
						<span className="chip">{HEX_STAGES[stage]}</span>
						{hex.terrain && <span className="chip quiet">{terrainById(hex.terrain).name}</span>}
						{partyHere && <span className="chip live">The party is here</span>}
					</p>
					{stage === HEX.rumoured && <p className="muted">You have only heard of this place.</p>}
					{stage === HEX.sighted && <p className="muted">Seen from a distance. Nobody has set foot here yet.</p>}
					{hex.text && <Prose text={hex.text} linkBase={`${path}/library`} />}
				</>
			)}

			{isDm && (
				<>
					<Field label="What the party knows">
						<Segmented label="What the party knows" options={HEX_STAGES} value={stage} disabled={act.busy} onChange={(s) => run(() => api("POST", `${base}/maps/${map.id}/reveal`, { cells: [cell], stage: s }))} />
					</Field>
					{partyHere ? (
						<p className="chips">
							<span className="chip live">The party is here</span>
						</p>
					) : (
						<button className="small" disabled={act.busy} onClick={() => run(() => api("POST", `${base}/maps/${map.id}/party`, { at: cell, reveal: true }))}>
							The party arrives here
						</button>
					)}
					<Field label="Name" hint="Players see it once the hex is rumoured.">
						<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
					</Field>
					<Field label="Terrain">
						<select value={terrain} onChange={(e) => setTerrain(e.target.value)}>
							{TERRAINS.map((t) => (
								<option key={t.id} value={t.id}>
									{t.name}
								</option>
							))}
						</select>
					</Field>
					<Field label="What players read once they have visited" hint="[[An Entry’s Title]] links to the library.">
						<textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} maxLength={8000} />
					</Field>
					<Field label="Your notes" hint="Never shown to players.">
						<textarea rows={3} value={dmNotes} onChange={(e) => setDmNotes(e.target.value)} maxLength={8000} />
					</Field>
					<button className="primary" disabled={act.busy || !dirty} onClick={() => run(() => api("PUT", `${base}/maps/${map.id}/hexes`, { hexes: [{ ...cell, name, terrain, text, dmNotes }] }))}>
						{dirty ? "Save this hex" : "Saved"}
					</button>
				</>
			)}

			{(places.length > 0 || isDm) && <h4>Here</h4>}
			{places.map((p) => (
				<PlaceCard key={p.id} place={p} onChanged={props.reload} onEdit={() => props.onEditPlace(p)} onNewMap={() => props.onNewMap(p)} />
			))}
			{isDm && (
				<button className="small" onClick={props.onAddPlace}>
					Add a place in this hex
				</button>
			)}

			{(hex || isDm) && (
				<>
					<h4>Notes</h4>
					{notes.length === 0 && <p className="muted small">No notes here yet.</p>}
					<ul className="notes">
						{notes.map((n) => (
							<li key={n.id}>
								<span className="grow">
									{n.text} <span className="muted small">{n.mine ? (n.shared ? "you" : "you, private") : n.author}</span>
								</span>
								{(n.mine || isDm) && canWrite && (
									<button className="ghost small" title="Delete note" onClick={() => run(() => api("DELETE", `${base}/notes/${n.id}`))}>
										✕
									</button>
								)}
							</li>
						))}
					</ul>
					{canWrite && (
						<div className="note-form">
							<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Come back with rope…" maxLength={1000} />
							<div className="row">
								<label className="check small">
									<input type="checkbox" checked={notePrivate} onChange={(e) => setNotePrivate(e.target.checked)} />
									<span>Only I can see it</span>
								</label>
								<span className="spacer" />
								<button
									className="small"
									disabled={act.busy || !note.trim()}
									onClick={() =>
										run(async () => {
											await api("POST", `${base}/maps/${map.id}/notes`, { ...cell, text: note, shared: !notePrivate });
											setNote("");
										})
									}
								>
									Add note
								</button>
							</div>
						</div>
					)}
				</>
			)}
			<ErrorLine error={act.error} />
		</div>
	);
}

// ---------- dialogs ----------

function NewMapModal(props: { parentPlaceId?: string; onClose: () => void; onDone: () => Promise<void> }): ReactNode {
	const { base, path } = useCampaign();
	const [name, setName] = useState("");
	const [kind, setKind] = useState<"hex" | "pin">(props.parentPlaceId ? "pin" : "hex");
	const [cols, setCols] = useState(24);
	const [rows, setRows] = useState(16);
	const [orientation, setOrientation] = useState("pointy");
	const act = useAction();
	return (
		<Modal title={props.parentPlaceId ? "A map for this place" : "A new map"} onClose={props.onClose}>
			<Field label="Name">
				<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
			</Field>
			<Field label="Kind of map" hint={kind === "hex" ? "A grid of hexes the party uncovers one by one: a region, a wilderness, a hive." : "One picture with places marked on it: a town, a temple district, a ship."}>
				<select value={kind} onChange={(e) => setKind(e.target.value as "hex" | "pin")}>
					<option value="hex">Hex map</option>
					<option value="pin">Picture map</option>
				</select>
			</Field>
			{kind === "hex" && (
				<>
					<div className="two">
						<Field label="Hexes across">
							<input type="number" min={1} max={120} value={cols} onChange={(e) => setCols(Number(e.target.value))} />
						</Field>
						<Field label="Hexes down">
							<input type="number" min={1} max={120} value={rows} onChange={(e) => setRows(Number(e.target.value))} />
						</Field>
					</div>
					<Field label="Hexes point" hint="You can change the size later, and put your own picture underneath.">
						<select value={orientation} onChange={(e) => setOrientation(e.target.value)}>
							<option value="pointy">Up (rows run straight across)</option>
							<option value="flat">Sideways (columns run straight down)</option>
						</select>
					</Field>
				</>
			)}
			<div className="row">
				<button
					className="primary"
					disabled={act.busy || !name.trim()}
					onClick={() =>
						void act.run(async () => {
							const { id } = await api<{ id: string }>("POST", `${base}/maps`, { name, kind, cols, rows, orientation, parentPlaceId: props.parentPlaceId });
							await props.onDone();
							props.onClose();
							navigate(`${path}/map/${id}`);
						})
					}
				>
					Make the map
				</button>
				<button className="ghost" onClick={props.onClose}>
					Cancel
				</button>
			</div>
			<ErrorLine error={act.error} />
		</Modal>
	);
}

function MapSettingsModal(props: { map: MapView; onClose: () => void; onDone: () => Promise<void> }): ReactNode {
	const { map } = props;
	const { base } = useCampaign();
	const [name, setName] = useState(map.name);
	const [cols, setCols] = useState(map.cols ?? 1);
	const [rows, setRows] = useState(map.rows ?? 1);
	const [orientation, setOrientation] = useState(map.orientation);
	const [file, setFile] = useState<File | null>(null);
	const act = useAction();
	const hex = map.kind === "hex";

	const save = (): void =>
		void act.run(async () => {
			const body: Record<string, unknown> = { name };
			if (hex) Object.assign(body, { cols, rows, orientation });
			if (file) {
				const size = await new Promise<{ w: number; h: number }>((resolve, reject) => {
					const img = new Image();
					img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
					img.onerror = () => reject(new Error("That picture could not be opened."));
					img.src = URL.createObjectURL(file);
				});
				const form = new FormData();
				form.set("file", file);
				form.set("purpose", "map-image");
				const { id } = await sendForm<{ id: string }>(`${base}/files`, form);
				body.image = { fileId: id, ...size };
			}
			await api("PATCH", `${base}/maps/${map.id}`, body);
			await props.onDone();
			props.onClose();
		});

	return (
		<Modal title="Map settings" onClose={props.onClose}>
			<Field label="Name">
				<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
			</Field>
			{hex ? (
				<>
					<div className="two">
						<Field label="Hexes across">
							<input type="number" min={1} max={120} value={cols} onChange={(e) => setCols(Number(e.target.value))} />
						</Field>
						<Field label="Hexes down">
							<input type="number" min={1} max={120} value={rows} onChange={(e) => setRows(Number(e.target.value))} />
						</Field>
					</div>
					<Field label="Hexes point" hint="Making the map smaller hides the hexes beyond the edge but keeps what you wrote in them. Turning the hexes moves every hex, so do it before you paint.">
						<select value={orientation} onChange={(e) => setOrientation(e.target.value as MapView["orientation"])}>
							<option value="pointy">Up (rows run straight across)</option>
							<option value="flat">Sideways (columns run straight down)</option>
						</select>
					</Field>
				</>
			) : (
				<Field label="Picture" hint="Players see the whole picture once they can open this map. Up to 12 MB.">
					<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
				</Field>
			)}
			<div className="row">
				<button className="primary" disabled={act.busy || !name.trim()} onClick={save}>
					Save
				</button>
				<button className="ghost" onClick={props.onClose}>
					Cancel
				</button>
			</div>
			<ErrorLine error={act.error} />
		</Modal>
	);
}
