// The bastion as a base-builder: the grounds on a 5-foot grid, facilities that snap to
// it, a build bar along the bottom and a panel for whatever is selected. Every change
// is an action: applied here at once so the screen answers, then sent to the server,
// whose answer replaces ours.

import { type ReactNode, type PointerEvent as RPointerEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, errorText, useViewAs } from "../../../web/api.ts";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { Link } from "../../../web/router.tsx";
import { usePanZoom } from "../../map/ui/usePanZoom.ts";
import { type Action, type Bastion, type BastionView, FACILITY_BY_KEY, type Piece, SIDE, type Space, apply, areaProblem, defenderCount, pieces, slotsForLevel } from "../rules.ts";
import { BuildBar } from "./BuildBar.tsx";
import { FacilityPanel, OverviewPanel } from "./Panels.tsx";
import { Room } from "./Room.tsx";
import { TurnDialog } from "./Turn.tsx";

/** World units to one 5-foot square. */
const C = 40;
const uid = (): string => Math.random().toString(36).slice(2, 10);
export const fmt = (n: number): string => n.toLocaleString();

export type Placing = { kind: "move"; id: string } | { kind: "special"; key: string; force: boolean } | { kind: "basic"; type: string; space: Space; free: boolean };

export interface BastionState {
	view: BastionView | null;
	b: Bastion | null;
	/** Make changes. Returns "" if they stand, or why not. */
	act: (...actions: Action[]) => string;
	error: string | null;
	setError: (e: string | null) => void;
	missing: boolean;
	syncing: boolean;
	reload: () => Promise<void>;
	/** Take the server's word for the whole bastion (after a turn, say). */
	adopt: (v: BastionView) => void;
	url: string;
}

function useBastion(id: string): BastionState {
	const { base, isDm } = useCampaign();
	const viewAs = useViewAs();
	const url = `${base}/bastions/${id}`;
	const [view, setView] = useState<BastionView | null>(null);
	const [b, setB] = useState<Bastion | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [missing, setMissing] = useState(false);
	const [syncing, setSyncing] = useState(false);
	const known = useRef<BastionView | null>(null);
	const queue = useRef<Action[]>([]);
	const sending = useRef<Action[]>([]);
	const who = { isDm };

	// What the server last said, plus everything it has not answered yet.
	const show = (): void => {
		const v = known.current;
		if (!v) return;
		const d = structuredClone(v.data);
		for (const a of [...sending.current, ...queue.current]) apply(d, a, who);
		setB(d);
		setView(v);
	};
	const adopt = (v: BastionView): void => {
		known.current = v;
		show();
	};
	const reload = useCallback(async (): Promise<void> => {
		try {
			adopt(await api<BastionView>("GET", url));
			setMissing(false);
		} catch {
			setMissing(true);
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [url, viewAs]);
	useEffect(() => {
		queue.current = [];
		sending.current = [];
		void reload();
	}, [reload]);

	const flush = async (): Promise<void> => {
		if (sending.current.length || !queue.current.length || !known.current) return;
		sending.current = queue.current;
		queue.current = [];
		setSyncing(true);
		try {
			const v = await api<BastionView>("POST", `${url}/act`, { version: known.current.version, actions: sending.current });
			sending.current = [];
			adopt(v);
		} catch (e) {
			sending.current = [];
			queue.current = [];
			setError(errorText(e));
			await reload();
		}
		if (queue.current.length) void flush();
		else setSyncing(false);
	};

	const act = (...actions: Action[]): string => {
		if (!b) return "Still loading.";
		const d = structuredClone(b);
		for (const a of actions) {
			const why = apply(d, a, who);
			if (why) {
				setError(why);
				return why;
			}
		}
		setError(null);
		queue.current.push(...actions);
		setB(d);
		void flush();
		return "";
	};

	return { view, b, act, error, setError, missing, syncing, reload, adopt, url };
}

export function Builder(props: { id: string }): ReactNode {
	const { path } = useCampaign();
	const st = useBastion(props.id);
	if (st.missing)
		return (
			<div className="center-screen">
				<div className="card signin">
					<h1>No such bastion</h1>
					<p className="muted">Either it does not exist, or it has not been approved yet and is not yours.</p>
					<Link to={`${path}/bastions`} className="button">
						All bastions
					</Link>
				</div>
			</div>
		);
	if (!st.b || !st.view) return <div className="center-screen muted">Raising the walls…</div>;
	return <Grounds st={st} b={st.b} view={st.view} />;
}

function Grounds(props: { st: BastionState; b: Bastion; view: BastionView }): ReactNode {
	const { st, b, view } = props;
	const { path, isDm } = useCampaign();
	const canEdit = view.canEdit;
	const [floor, setFloor] = useState(0);
	const [selected, setSelected] = useState<string | null>(null);
	const [placing, setPlacing] = useState<Placing | null>(null);
	const [rot, setRot] = useState(0);
	const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
	const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
	const [dropped, setDropped] = useState<string | null>(null);
	const [turnOpen, setTurnOpen] = useState(false);

	const all = useMemo(() => pieces(b), [b]);
	const f = Math.min(floor, b.plan.floors.length - 1);
	const here = all.filter((p) => b.plan.placed[p.id]?.f === f);
	const W = b.plan.w * C;
	const H = b.plan.h * C;
	const bounds = useMemo(() => ({ x: -1.5 * C, y: -1.5 * C, w: W + 3 * C, h: H + 3 * C }), [W, H]);

	const downPiece = useRef<string | null>(null);
	const grab = useRef<{ id: string; ox: number; oy: number } | null>(null);
	const dragNow = useRef(drag);
	dragNow.current = drag;
	const skipClick = useRef(false);

	const thud = (id: string): void => {
		setDropped(id);
		window.setTimeout(() => setDropped((d) => (d === id ? null : d)), 500);
	};

	function onStroke(w: { x: number; y: number }, phase: "start" | "move" | "end"): void {
		if (phase === "start") {
			const id = downPiece.current;
			const at = id ? b.plan.placed[id] : undefined;
			grab.current = id && at ? { id, ox: w.x / C - at.x, oy: w.y / C - at.y } : null;
			return;
		}
		const g = grab.current;
		if (!g) return;
		if (phase === "move") {
			if (pz.wasDrag()) setDrag({ id: g.id, x: Math.round(w.x / C - g.ox), y: Math.round(w.y / C - g.oy) });
			return;
		}
		const d = dragNow.current;
		const at = b.plan.placed[g.id];
		grab.current = null;
		setDrag(null);
		skipClick.current = true;
		if (d && at && (d.x !== at.x || d.y !== at.y) && !st.act({ type: "place", id: g.id, x: d.x, y: d.y, f, r: at.r })) thud(g.id);
		setSelected(g.id);
	}
	const pz = usePanZoom(bounds, `${view.id}:${b.plan.w}x${b.plan.h}`, { canPan: () => !(canEdit && !placing && downPiece.current), onStroke });

	// When the canvas changes width (the window, or the panel moving underneath), show the whole grounds again.
	useEffect(() => {
		const el = pz.ref.current;
		if (!el) return;
		let width = el.getBoundingClientRect().width;
		const watch = new ResizeObserver(() => {
			const w = el.getBoundingClientRect().width;
			if (Math.abs(w - width) > 2) {
				width = w;
				pz.fit();
			}
		});
		watch.observe(el);
		return () => watch.disconnect();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	// ---- placing something new, or something from the yard ----
	const ghostPiece: { side: number; art: string; space: Space; name: string; except?: string } | null = useMemo(() => {
		if (!placing) return null;
		if (placing.kind === "move") {
			const p = all.find((x) => x.id === placing.id);
			return p ? { side: p.side, art: p.art, space: p.space, name: p.name, except: p.id } : null;
		}
		if (placing.kind === "special") {
			const def = FACILITY_BY_KEY[placing.key]!;
			return { side: SIDE[def.space], art: def.key, space: def.space, name: def.name };
		}
		return { side: SIDE[placing.space], art: placing.type.toLowerCase().replace(/ /g, "-"), space: placing.space, name: placing.type };
	}, [placing, all]);
	const ghostBad = ghostPiece && ghost ? areaProblem(b, ghostPiece.side, { ...ghost, f }, ghostPiece.except, all) : "";

	const stopPlacing = (): void => {
		setPlacing(null);
		setGhost(null);
	};
	const pick = (p: Placing): void => {
		if (p.kind === "special" && FACILITY_BY_KEY[p.key]?.noMap) {
			st.act({ type: "addSpecial", key: p.key, id: uid(), force: p.force || undefined });
			return;
		}
		setPlacing(p);
		setSelected(null);
		setRot(p.kind === "move" ? (b.plan.placed[p.id]?.r ?? 0) : 0);
	};
	const commit = (spot: { x: number; y: number }): void => {
		if (!placing || !ghostPiece) return;
		const bad = areaProblem(b, ghostPiece.side, { ...spot, f }, ghostPiece.except, all);
		if (bad) {
			st.setError(bad);
			return;
		}
		const at = { x: spot.x, y: spot.y, f, r: rot };
		const id = placing.kind === "move" ? placing.id : uid();
		const why =
			placing.kind === "move"
				? st.act({ type: "place", id, ...at })
				: placing.kind === "special"
					? st.act({ type: "addSpecial", key: placing.key, id, at, force: placing.force || undefined })
					: st.act({ type: "addBasic", kind: placing.type, space: placing.space, id, at, free: placing.free || undefined });
		if (!why) {
			thud(id);
			setSelected(id);
			stopPlacing();
		}
	};

	const handlers = {
		onPointerDown: (e: RPointerEvent<SVGSVGElement>): void => {
			downPiece.current = (e.target as Element).closest?.("[data-piece]")?.getAttribute("data-piece") ?? null;
			// A drag that ended without a click must not swallow the next one.
			skipClick.current = false;
			pz.handlers.onPointerDown(e);
		},
		onPointerMove: (e: RPointerEvent<SVGSVGElement>): void => {
			pz.handlers.onPointerMove(e);
			if (ghostPiece) {
				const w = pz.toWorld(e.clientX, e.clientY);
				const x = Math.round(w.x / C - ghostPiece.side / 2);
				const y = Math.round(w.y / C - ghostPiece.side / 2);
				setGhost((g) => (g && g.x === x && g.y === y ? g : { x, y }));
			}
		},
		onPointerUp: pz.handlers.onPointerUp,
		onPointerCancel: pz.handlers.onPointerCancel,
	};
	const onClick = (e: React.MouseEvent<SVGSVGElement>): void => {
		if (skipClick.current) {
			skipClick.current = false;
			return;
		}
		if (pz.wasDrag()) return;
		if (placing && ghostPiece) {
			// Where the click landed, not where the pointer last moved: a tap has no move before it.
			const w = pz.toWorld(e.clientX, e.clientY);
			const spot = { x: Math.round(w.x / C - ghostPiece.side / 2), y: Math.round(w.y / C - ghostPiece.side / 2) };
			setGhost(spot);
			commit(spot);
			return;
		}
		setSelected((e.target as Element).closest?.("[data-piece]")?.getAttribute("data-piece") ?? null);
	};

	// ---- keys: R turns, Esc lets go, Delete sends to the yard, arrows nudge ----
	useEffect(() => {
		const onKey = (e: KeyboardEvent): void => {
			const t = e.target as HTMLElement | null;
			if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
			if (turnOpen || e.ctrlKey || e.metaKey || e.altKey) return;
			const at = selected ? b.plan.placed[selected] : undefined;
			if (e.key === "Escape") {
				if (placing) stopPlacing();
				else setSelected(null);
			} else if (e.key === "r" || e.key === "R") {
				if (placing) setRot((r) => (r + 1) % 4);
				else if (canEdit && selected && at) st.act({ type: "place", id: selected, ...at, r: (at.r + 1) % 4 });
			} else if ((e.key === "Delete" || e.key === "Backspace") && canEdit && selected && at) {
				st.act({ type: "unplace", id: selected });
			} else if (e.key.startsWith("Arrow") && canEdit && selected && at && !placing) {
				e.preventDefault();
				const dx = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
				const dy = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
				st.act({ type: "place", id: selected, ...at, x: at.x + dx, y: at.y + dy });
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	// A message from the rules fades on its own.
	useEffect(() => {
		if (!st.error) return;
		const t = window.setTimeout(() => st.setError(null), 4500);
		return () => window.clearTimeout(t);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [st.error]);

	const sel = selected ? all.find((p) => p.id === selected) : undefined;
	const selSpecial = selected && !sel ? b.specials.find((s) => s.id === selected) : undefined;
	const slots = slotsForLevel(b.level);
	const waiting = view.turnsWaiting;
	const ordered = [...here].sort((a, c) => Number(a.id === selected || a.id === drag?.id) - Number(c.id === selected || c.id === drag?.id));

	return (
		<div className="b-wrap">
			<div className="b-hud">
				<Link to={`${path}/bastions`} className="button small" title="All bastions">
					←
				</Link>
				<h2>{view.name}</h2>
				{view.status !== "approved" && <span className={`chip ${view.status === "returned" ? "rumour-debunked" : "secret"}`}>{view.status === "proposed" ? "Waiting for the DM" : "Sent back by the DM"}</span>}
				<span className="muted small hide-narrow">{view.ownerName}</span>
				{view.offer && <span className={`chip ${view.offer.toMe ? "live" : "quiet"}`}>{view.offer.toMe ? "Offered to you" : `On offer to ${view.offer.toName}`}</span>}
				<span className="spacer" />
				<Res label="Gold" value={fmt(b.gold)} tone={b.gold < 0 ? "bad" : "gold"} />
				<Res label="Level" value={String(b.level)} />
				<Res label="Special" value={`${b.specials.length}/${slots}`} tone={b.specials.length > slots ? "bad" : undefined} />
				<Res label="Defenders" value={String(defenderCount(b))} />
				<Res label={`Day ${b.day}`} value={`Turn ${b.turn}`} />
				{canEdit && b.pending ? (
					<button className="primary pulse" onClick={() => setTurnOpen(true)}>
						Event waiting
					</button>
				) : canEdit && view.status === "approved" && (waiting > 0 || isDm) ? (
					<button className={`primary${waiting > 0 ? " pulse" : ""}`} disabled={st.syncing} onClick={() => setTurnOpen(true)}>
						Bastion turn{waiting > 0 ? ` · ${waiting} waiting` : ""}
					</button>
				) : (
					view.status === "approved" && canEdit && <span className="muted small">Next turn: when the DM calls it</span>
				)}
			</div>

			<div className="b-body">
				<div className="b-main">
					<div className="b-canvas">
						<svg ref={pz.ref} className={`grounds${placing ? " placing" : ""}${drag ? " dragging" : ""}`} {...handlers} onClick={onClick} onPointerLeave={() => setGhost(null)} onContextMenu={(e) => (placing ? (e.preventDefault(), stopPlacing()) : undefined)}>
							<defs>
								<pattern id="b-grid" width={C} height={C} patternUnits="userSpaceOnUse">
									<path d={`M ${C} 0 H 0 V ${C}`} className="grid-line" />
								</pattern>
								<pattern id="b-turf" width={200} height={200} patternUnits="userSpaceOnUse">
									<rect width={200} height={200} className="turf-base" />
									{TUFTS.map(([x, y, r, c], i) => (
										<circle key={i} cx={x} cy={y} r={r} className={`tuft t${c}`} />
									))}
								</pattern>
								<pattern id="b-scaffold" width={14} height={14} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
									<rect width={14} height={14} fill="rgba(20,16,12,0.55)" />
									<rect width={5} height={14} fill="rgba(201,162,75,0.5)" />
								</pattern>
							</defs>
							<g transform={pz.transform}>
								<rect className="yard-edge" x={-10} y={-10} width={W + 20} height={H + 20} rx={14} />
								<rect className={f === 0 ? "turf" : "boards"} width={W} height={H} rx={6} />
								<rect className="grid" width={W} height={H} fill="url(#b-grid)" />
								{f === 0 && <Walls b={b} />}
								{ordered.map((p) => {
									const at = b.plan.placed[p.id]!;
									const d = drag?.id === p.id ? drag : null;
									return (
										<PieceView
											key={p.id}
											p={p}
											x={d ? d.x : at.x}
											y={d ? d.y : at.y}
											r={at.r}
											k={pz.view.k}
											selected={selected === p.id}
											lifted={!!d}
											bad={d ? !!areaProblem(b, p.side, { x: d.x, y: d.y, f }, p.id, all) : false}
											dropped={dropped === p.id}
											hidden={placing?.kind === "move" && placing.id === p.id}
											movable={canEdit}
											turn={b.turn}
										/>
									);
								})}
								{ghostPiece && ghost && (
									<g className={`b-ghost ${ghostBad ? "bad" : "ok"}`} transform={`translate(${ghost.x * C} ${ghost.y * C})`}>
										<g opacity={0.78}>
											<Room art={ghostPiece.art} space={ghostPiece.space} name={ghostPiece.name} size={ghostPiece.side * C} r={rot} />
										</g>
										<rect className="ghost-tint" width={ghostPiece.side * C} height={ghostPiece.side * C} rx={5} />
									</g>
								)}
							</g>
						</svg>

						<div className="b-floors">
							{b.plan.floors.map((name, i) => (
								<button key={i} className={`small${i === f ? " on" : ""}`} onClick={() => setFloor(i)} title={i === f && canEdit ? "This floor" : undefined}>
									{name}
								</button>
							))}
							{canEdit && b.plan.floors.length < 6 && (
								<button className="small ghost" title="Add a floor" onClick={() => !st.act({ type: "addFloor", name: b.plan.floors.length === 1 ? "Upper floor" : `Floor ${b.plan.floors.length + 1}` }) && setFloor(b.plan.floors.length)}>
									+ Floor
								</button>
							)}
							{canEdit && f > 0 && here.length === 0 && (
								<button className="small ghost danger" title="Remove this empty floor" onClick={() => !st.act({ type: "removeFloor", f }) && setFloor(0)}>
									Remove floor
								</button>
							)}
						</div>
						<div className="zoom b-zoom">
							<button className="small" onClick={() => pz.zoomBy(1.3)} aria-label="Zoom in">
								+
							</button>
							<button className="small" onClick={() => pz.zoomBy(1 / 1.3)} aria-label="Zoom out">
								−
							</button>
							<button className="small" onClick={pz.fit}>
								Fit
							</button>
						</div>
						{placing && ghostPiece && (
							<div className="b-hint">
								<b>{ghostPiece.name}</b> · click to set down · <kbd>R</kbd> turns it · <kbd>Esc</kbd> lets go
								<button className="small ghost" onClick={() => setRot((r) => (r + 1) % 4)}>
									Turn
								</button>
								<button className="small ghost" onClick={stopPlacing}>
									Cancel
								</button>
							</div>
						)}
						{st.error && (
							<div className="b-toast" role="alert">
								{st.error}
							</div>
						)}
					</div>
					{canEdit && <BuildBar b={b} all={all} placing={placing} onPick={pick} onCancel={stopPlacing} act={st.act} />}
				</div>

				<aside className="b-side">
					{sel || selSpecial ? (
						<FacilityPanel
							key={selected}
							st={st}
							b={b}
							piece={sel}
							special={sel?.spec ?? selSpecial}
							canEdit={canEdit}
							onClose={() => setSelected(null)}
							onMove={(id) => pick({ kind: "move", id })}
							onGone={() => setSelected(null)}
						/>
					) : (
						<OverviewPanel st={st} b={b} view={view} onSelect={setSelected} />
					)}
				</aside>
			</div>
			{turnOpen && <TurnDialog st={st} b={b} view={view} onClose={() => setTurnOpen(false)} />}
		</div>
	);
}

// A handful of fixed specks so the ground is not one flat colour.
const TUFTS: Array<[number, number, number, number]> = [
	[18, 24, 9, 1],
	[70, 12, 6, 2],
	[130, 40, 11, 1],
	[176, 18, 5, 3],
	[44, 82, 7, 3],
	[100, 96, 12, 2],
	[160, 110, 8, 1],
	[22, 146, 10, 2],
	[84, 160, 6, 1],
	[140, 172, 9, 3],
	[188, 150, 7, 2],
	[58, 124, 4, 1],
];

function Res(props: { label: string; value: string; tone?: "gold" | "bad" }): ReactNode {
	return (
		<span className={`res ${props.tone ?? ""}`}>
			<b>{props.value}</b>
			<small>{props.label}</small>
		</span>
	);
}

/** The defensive wall, built square by square clockwise from the gate. */
function Walls(props: { b: Bastion }): ReactNode {
	const { b } = props;
	const W = b.plan.w * C;
	const H = b.plan.h * C;
	const gate = C;
	const o = 7;
	// From the right gatepost, clockwise round the grounds, back to the left gatepost.
	const path = `M ${W / 2 + gate} ${H + o} H ${W + o} V ${-o} H ${-o} V ${H + o} H ${W / 2 - gate}`;
	const total = 2 * (W + H + 4 * o) - 2 * gate;
	const all = 2 * (b.plan.w + b.plan.h) - 2;
	const built = b.walls.enclosed ? total : Math.min(total, (b.walls.built / all) * total);
	const queued = b.walls.queue.reduce((n, q) => n + q.squares, 0);
	const planned = Math.min(total, built + (queued / all) * total);
	if (built <= 0 && planned <= 0) return null;
	return (
		<g className="walls">
			{planned > built && <path d={path} className="wall-planned" strokeDasharray={`0 ${built} ${planned - built} ${total * 2}`} />}
			{built > 0 && (
				<>
					<path d={path} className="wall-base" strokeDasharray={`${built} ${total * 2}`} />
					<path d={path} className="wall-top" strokeDasharray={`${built} ${total * 2}`} />
				</>
			)}
			{built >= total && (
				<>
					<rect className="gatepost" x={W / 2 - gate - 9} y={H + o - 9} width={18} height={18} rx={3} />
					<rect className="gatepost" x={W / 2 + gate - 9} y={H + o - 9} width={18} height={18} rx={3} />
				</>
			)}
		</g>
	);
}

function PieceView(props: { p: Piece; x: number; y: number; r: number; k: number; selected: boolean; lifted: boolean; bad: boolean; dropped: boolean; hidden: boolean; movable: boolean; turn: number }): ReactNode {
	const { p, k } = props;
	const size = p.side * C;
	const s = p.spec;
	const order = s?.order ?? null;
	const build = p.basic?.build;
	const px = 1 / k;
	const label = p.name;
	const labelW = (label.length * 6.6 + 14) * px;
	const fits = labelW < size - 4;
	const cls = ["piece", props.selected && "sel", props.lifted && "lifted", props.bad && "bad", props.dropped && "dropped", props.movable && "movable", s?.haunted && "haunted", fits && "fits"].filter(Boolean).join(" ");
	if (props.hidden) return null;
	const done = order && order.total > 0 ? 1 - order.daysLeft / order.total : 0;
	const b = 10 * px;
	return (
		<g data-piece={p.id} className={cls} transform={`translate(${props.x * C} ${props.y * C})`}>
			<g className="piece-body">
				<Room art={p.art} space={p.space} name={p.name} size={size} r={props.r} />
				{build && <rect className="scaffold" width={size} height={size} rx={5} fill="url(#b-scaffold)" />}
				{props.bad && <rect className="ghost-tint badfill" width={size} height={size} rx={5} />}
			</g>
			{build && (
				<text className="piece-note" x={size / 2} y={size / 2} fontSize={13 * px} textAnchor="middle" dominantBaseline="central">
					{build.kind === "enlarge" ? "Enlarging" : "Building"} · {build.daysLeft} d
				</text>
			)}
			{order && (
				<g className="order-bar">
					<rect x={4 * px} y={size - 9 * px} width={size - 8 * px} height={5 * px} rx={2.5 * px} className="bar-back" />
					<rect x={4 * px} y={size - 9 * px} width={Math.max(0, (size - 8 * px) * done)} height={5 * px} rx={2.5 * px} className="bar-fill" />
				</g>
			)}
			{(order || (s && s.offline > 0)) && (
				<g transform={`translate(${size - 4 * px} ${4 * px})`}>
					<rect className={`badge ${s && s.offline > 0 ? "off" : ""}`} x={-b * 2 - (order && !(s && s.offline > 0) ? order.order.length * 5.4 * px : 0)} y={0} width={b * 2 + (order && !(s && s.offline > 0) ? order.order.length * 5.4 * px : 0)} height={b * 1.7} rx={b * 0.85} />
					<text className="badge-text" x={-b - (order && !(s && s.offline > 0) ? (order.order.length * 5.4 * px) / 2 : 0)} y={b * 0.9} fontSize={10.5 * px} textAnchor="middle" dominantBaseline="central">
						{s && s.offline > 0 ? "!" : `${order!.order} ${order!.daysLeft}d`}
					</text>
				</g>
			)}
			{props.selected && <Brackets size={size} px={px} />}
			<g className="tag" transform={`translate(${size / 2} ${size + 12 * px})`}>
				<rect x={-labelW / 2} y={-9 * px} width={labelW} height={18 * px} rx={9 * px} />
				<text fontSize={11.5 * px} textAnchor="middle" dominantBaseline="central">
					{label}
				</text>
			</g>
		</g>
	);
}

/** Corner brackets round the selected facility, the way a base-builder marks its pick. */
function Brackets(props: { size: number; px: number }): ReactNode {
	const { size, px } = props;
	const o = -5 * px;
	const e = size + 5 * px;
	const l = Math.min(size * 0.28, 16 * px + size * 0.1);
	return (
		<path
			className="brackets"
			strokeWidth={2.5 * px}
			d={`M ${o} ${o + l} V ${o} H ${o + l} M ${e - l} ${o} H ${e} V ${o + l} M ${e} ${e - l} V ${e} H ${e - l} M ${o + l} ${e} H ${o} V ${e - l}`}
		/>
	);
}
