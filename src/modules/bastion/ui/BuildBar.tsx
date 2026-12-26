// The build bar along the bottom of the grounds: pick a facility and it comes to hand,
// ready to set down on the grid.

import { type ReactNode, useState } from "react";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { type Action, BASIC_ADD, BASIC_TYPES, type Bastion, FACILITIES, type FacilityDef, type Piece, SIDE, SOURCES, SPACES, type Space, WALL, basicArtKey, blockers, slotsForLevel } from "../rules.ts";
import { type Placing, fmt } from "./Builder.tsx";
import { Thumb } from "./Room.tsx";

type Tab = "special" | "basic" | "yard" | "walls";

const BASIC_BLURB: Record<string, string> = {
	Bedroom: "Somewhere to sleep.",
	"Dining Room": "A table for the whole company.",
	Parlor: "For guests and quiet talk.",
	Courtyard: "Open ground inside the walls.",
	Kitchen: "Hearth, pots and pantry.",
	Storage: "Crates, barrels and shelves.",
};

export function BuildBar(props: { b: Bastion; all: Piece[]; placing: Placing | null; onPick: (p: Placing) => void; onCancel: () => void; act: (...a: Action[]) => string }): ReactNode {
	const { b, all, placing } = props;
	const { isDm } = useCampaign();
	const [tab, setTab] = useState<Tab>("special");
	const [src, setSrc] = useState<string>("all");
	const [size, setSize] = useState<Space>("Roomy");
	const [waive, setWaive] = useState(false);
	const [find, setFind] = useState("");
	const [open, setOpen] = useState(true);

	const yard = all.filter((p) => !b.plan.placed[p.id]);
	const slots = slotsForLevel(b.level);
	const full = b.specials.length >= slots;
	const force = isDm && waive;
	const why = (def: FacilityDef): string => {
		if (force) return "";
		const blocked = blockers(b, def);
		if (blocked.length) return blocked.join(" · ");
		if (full) return b.level < 5 ? "Special facilities start at level 5" : `All ${slots} special slots are used`;
		return "";
	};
	const q = find.trim().toLowerCase();
	const list = FACILITIES.filter((d) => (src === "all" || d.src === src) && (!q || d.name.toLowerCase().includes(q)));
	// What you can build first, then what you cannot yet, each in level order.
	const sorted = [...list].sort((a, c) => Number(!!why(a)) - Number(!!why(c)) || a.level - c.level || a.name.localeCompare(c.name));
	const picked = (p: Placing): boolean => JSON.stringify(p) === JSON.stringify(placing);

	const perimeter = 2 * (b.plan.w + b.plan.h) - 2;
	const queued = b.walls.queue.reduce((n, w) => n + w.squares, 0);
	const left = Math.max(0, perimeter - b.walls.built - queued);

	return (
		<div className={`b-bar${open ? "" : " shut"}`}>
			<div className="b-bar-tabs">
				{(
					[
						["special", `Special ${b.specials.length}/${slots}`],
						["basic", "Rooms"],
						["yard", `Yard${yard.length ? ` · ${yard.length}` : ""}`],
						["walls", "Walls"],
					] as Array<[Tab, string]>
				).map(([k, label]) => (
					<button
						key={k}
						className={`b-tab${tab === k && open ? " on" : ""}${k === "yard" && yard.length ? " alert" : ""}`}
						onClick={() => {
							setTab(k);
							setOpen(true);
						}}
					>
						{label}
					</button>
				))}
				<span className="spacer" />
				{open && tab === "special" && (
					<>
						<input className="b-find" placeholder="Find…" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a facility" />
						<select value={src} onChange={(e) => setSrc(e.target.value)} aria-label="Which book" title="Which book">
							<option value="all">Every book</option>
							{Object.entries(SOURCES).map(([k, name]) => (
								<option key={k} value={k}>
									{name}
								</option>
							))}
						</select>
						{isDm && (
							<label className="b-waive" title="Build without checking level, prerequisites or slots">
								<input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} /> Waive limits
							</label>
						)}
					</>
				)}
				{open && tab === "basic" && (
					<span className="b-sizes">
						{SPACES.map((s) => (
							<button key={s} className={`small${size === s ? " on" : ""}`} onClick={() => setSize(s)} title={`${SIDE[s]} × ${SIDE[s]} squares`}>
								{s} · {fmt(BASIC_ADD[s].cost)} GP
							</button>
						))}
						{isDm && (
							<label className="b-waive" title="Add the room at once and for nothing">
								<input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} /> Grant free
							</label>
						)}
					</span>
				)}
				<button className="small ghost" onClick={() => setOpen(!open)} aria-label={open ? "Hide the build bar" : "Show the build bar"}>
					{open ? "▾" : "▴"}
				</button>
			</div>

			{open && tab === "special" && (
				<div className="b-cards">
					{sorted.map((d) => {
						const locked = why(d);
						const p: Placing = { kind: "special", key: d.key, force };
						return (
							<button key={d.key} className={`b-card${locked ? " locked" : ""}${picked(p) ? " on" : ""}`} disabled={!!locked} onClick={() => (picked(p) ? props.onCancel() : props.onPick(p))} title={locked ? `${d.name}: ${locked}` : d.desc}>
								<Thumb art={d.key} space={d.space} name={d.name} />
								<span className="b-card-name">{d.name}</span>
								<span className="b-card-meta">
									{locked || (
										<>
											Lv {d.level} · {d.noMap ? "no room needed" : `${d.space} ${SIDE[d.space]}×${SIDE[d.space]}`}
										</>
									)}
								</span>
								{locked && <span className="b-lock">🔒</span>}
							</button>
						);
					})}
					{sorted.length === 0 && <p className="muted b-none">No facility matches.</p>}
				</div>
			)}

			{open && tab === "basic" && (
				<div className="b-cards">
					{BASIC_TYPES.map((t) => {
						const p: Placing = { kind: "basic", type: t, space: size, free: force };
						const cost = BASIC_ADD[size].cost;
						const poor = !force && !isDm && b.gold < cost;
						return (
							<button key={t} className={`b-card${poor ? " locked" : ""}${picked(p) ? " on" : ""}`} disabled={poor} onClick={() => (picked(p) ? props.onCancel() : props.onPick(p))} title={poor ? `Costs ${fmt(cost)} GP` : BASIC_BLURB[t]}>
								<Thumb art={basicArtKey(t)} space={size} name={t} />
								<span className="b-card-name">{t}</span>
								<span className="b-card-meta">{poor ? `Needs ${fmt(cost)} GP` : force ? "Granted · ready now" : `${fmt(cost)} GP · ${BASIC_ADD[size].days} days`}</span>
							</button>
						);
					})}
				</div>
			)}

			{open && tab === "yard" && (
				<div className="b-cards">
					{yard.length === 0 && <p className="muted b-none">Nothing is waiting in the yard. Facilities you lift off the plan wait here until you set them down again.</p>}
					{yard.map((piece) => {
						const p: Placing = { kind: "move", id: piece.id };
						return (
							<button key={piece.id} className={`b-card${picked(p) ? " on" : ""}`} onClick={() => (picked(p) ? props.onCancel() : props.onPick(p))} title="Pick up and set down on the plan">
								<Thumb art={piece.art} space={piece.space} name={piece.name} />
								<span className="b-card-name">{piece.name}</span>
								<span className="b-card-meta">
									{piece.space} {piece.side}×{piece.side}
								</span>
							</button>
						);
					})}
				</div>
			)}

			{open && tab === "walls" && (
				<div className="b-walls">
					<div>
						<b>
							{b.walls.built} of {perimeter}
						</b>{" "}
						squares of defensive wall stand{queued ? `, ${queued} more are going up` : ""}.{" "}
						<span className="muted">
							Each 5-foot square costs {WALL.cost} GP and takes {WALL.days} days.
						</span>
					</div>
					<div className="row wrap">
						{[4, 10, 20].filter((n) => n <= left).map((n) => (
							<button key={n} className="small" disabled={!isDm && b.gold < n * WALL.cost} onClick={() => props.act({ type: "walls", squares: n })}>
								Build {n} · {fmt(n * WALL.cost)} GP
							</button>
						))}
						{left > 0 && (
							<button className="small" disabled={!isDm && b.gold < left * WALL.cost} onClick={() => props.act({ type: "walls", squares: left })}>
								Close the ring ({left}) · {fmt(left * WALL.cost)} GP
							</button>
						)}
						<label className="b-waive" title="The whole bastion counts as walled in, however the squares add up">
							<input type="checkbox" checked={b.walls.enclosed} onChange={(e) => props.act({ type: "enclosed", on: e.target.checked })} /> Fully enclosed
						</label>
					</div>
				</div>
			)}
		</div>
	);
}
