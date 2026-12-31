// The DM's editor for a list of effects: what a downtime result, a puzzle box's reward
// or a grant does. Used wherever one of those is written.

import type { ReactNode } from "react";
import type { ItemView, PartyView } from "../modules/characters/rules.ts";
import type { ClocksView } from "../modules/clocks/rules.ts";
import type { FactionsView, Rank } from "../modules/factions/rules.ts";
import type { DowntimeView } from "../modules/downtime/rules.ts";
import type { PuzzlesView } from "../modules/puzzles/rules.ts";
import { EFFECT_NAMES, type Effect, type EffectType } from "../shared/effects.ts";
import { HEX_STAGES, type LoreEntryView } from "../shared/types.ts";
import { useLoad } from "./api.ts";

/** The things an effect can point at, for the pickers. Only the DM can load them. */
export interface Refs {
	items: ItemView[];
	recipes: Array<{ id: string; name: string }>;
	/** Puzzle boxes made and not yet handed to anyone. */
	boxes: Array<{ id: string; name: string }>;
	entries: Array<{ id: string; title: string; stages: Array<{ id: string; label: string }> }>;
	maps: Array<{ id: string; name: string }>;
	factions: Array<{ id: string; name: string; ranks: Rank[] }>;
	/** People the party does not know yet. */
	contacts: Array<{ id: string; name: string }>;
	clocks: Array<{ id: string; name: string }>;
	reload: () => void;
}

export function useRefs(base: string, isDm: boolean): Refs {
	const party = useLoad<PartyView>(isDm ? `${base}/party` : null);
	const downtime = useLoad<DowntimeView>(isDm ? `${base}/downtime` : null);
	const puzzles = useLoad<PuzzlesView>(isDm ? `${base}/puzzles` : null);
	const lore = useLoad<{ entries: LoreEntryView[] }>(isDm ? `${base}/lore` : null);
	const maps = useLoad<{ maps: Array<{ id: string; name: string; kind: string }> }>(isDm ? `${base}/maps` : null);
	const factions = useLoad<FactionsView>(isDm ? `${base}/factions` : null);
	const clocks = useLoad<ClocksView>(isDm ? `${base}/clocks` : null);
	return {
		items: party.data?.catalog ?? [],
		recipes: downtime.data?.recipes ?? [],
		boxes: (puzzles.data?.boxes ?? []).filter((b) => !b.holderId),
		entries: (lore.data?.entries ?? []).map((e) => ({ id: e.id, title: e.title, stages: e.stages.map((s, i) => ({ id: s.id, label: s.label || `Stage ${i + 1}` })) })),
		maps: (maps.data?.maps ?? []).filter((m) => m.kind === "hex"),
		factions: (factions.data?.factions ?? []).map((f) => ({ id: f.id, name: f.name, ranks: f.ranks })),
		contacts: [...(factions.data?.factions ?? []).flatMap((f) => f.contacts), ...(factions.data?.loose ?? [])].filter((p) => !p.known).map((p) => ({ id: p.id, name: p.role ? `${p.name} (${p.role})` : p.name })),
		clocks: (clocks.data?.clocks ?? []).map((k) => ({ id: k.id, name: k.name })),
		reload: () => {
			void party.reload();
			void downtime.reload();
			void puzzles.reload();
			void factions.reload();
			void clocks.reload();
		},
	};
}

export function ItemSelect(props: { items: Array<{ id: string; name: string }>; value: string; onChange: (id: string) => void; none?: string }): ReactNode {
	return (
		<select value={props.value} onChange={(e) => props.onChange(e.target.value)}>
			<option value="">{props.none ?? "Choose an item…"}</option>
			{props.items.map((i) => (
				<option key={i.id} value={i.id}>
					{i.name}
				</option>
			))}
		</select>
	);
}

/** A list of "this many of that item": a cost, a recipe's ingredients. */
export function StockEditor(props: { value: Array<{ itemId: string; qty: number }>; onChange: (v: Array<{ itemId: string; qty: number }>) => void; items: Array<{ id: string; name: string }>; add: string }): ReactNode {
	const set = (i: number, patch: Partial<{ itemId: string; qty: number }>): void => props.onChange(props.value.map((row, j) => (j === i ? { ...row, ...patch } : row)));
	return (
		<div className="fx-list">
			{props.value.map((row, i) => (
				<div className="fx-row" key={i}>
					<input className="fx-num" type="number" min={1} max={99} value={row.qty} onChange={(e) => set(i, { qty: Math.max(1, Number(e.target.value) || 1) })} aria-label="How many" />
					<ItemSelect items={props.items} value={row.itemId} onChange={(itemId) => set(i, { itemId })} />
					<button className="ghost small" onClick={() => props.onChange(props.value.filter((_, j) => j !== i))} aria-label="Remove">
						✕
					</button>
				</div>
			))}
			<button className="small" onClick={() => props.onChange([...props.value, { itemId: props.items[0]?.id ?? "", qty: 1 }])} disabled={props.items.length === 0 || props.value.length >= 8}>
				{props.add}
			</button>
			{props.items.length === 0 && <span className="field-hint">There are no items yet. Add some on the Party page.</span>}
		</div>
	);
}

function fresh(type: EffectType, refs: Refs): Effect {
	switch (type) {
		case "gold":
			return { type, amount: "10" };
		case "days":
			return { type, amount: "1" };
		case "item":
			return { type, itemId: refs.items[0]?.id ?? "", qty: "1" };
		case "loot":
			return { type, picks: 1, rows: [{ itemId: refs.items[0]?.id ?? "", qty: "1", weight: 1 }] };
		case "lore":
			return { type, stageId: "", secret: false };
		case "rumour":
			return { type };
		case "hex":
			return { type, mapId: refs.maps[0]?.id ?? "", col: 0, row: 0, stage: 2 };
		case "recipe":
			return { type, recipeId: refs.recipes[0]?.id ?? "" };
		case "box":
			return { type, boxId: refs.boxes[0]?.id ?? "" };
		case "rep":
			return { type, factionId: refs.factions[0]?.id ?? "", amount: "1" };
		case "heat":
			return { type, amount: "1" };
		case "contact":
			return { type, contactId: refs.contacts[0]?.id ?? "" };
		case "clock":
			return { type, clockId: refs.clocks[0]?.id ?? "", amount: "1" };
		case "note":
			return { type, text: "" };
	}
}

const Dice = (props: { value: string; onChange: (v: string) => void; label: string }): ReactNode => (
	<input className="fx-dice" value={props.value} onChange={(e) => props.onChange(e.target.value)} maxLength={20} placeholder="2d6" aria-label={props.label} title="A number, or dice: 3, 2d6, 1d4+1. A minus takes away." />
);

function One(props: { effect: Effect; onChange: (e: Effect) => void; refs: Refs }): ReactNode {
	const { effect: e, onChange, refs } = props;
	switch (e.type) {
		case "gold":
			return (
				<>
					<Dice value={e.amount} onChange={(amount) => onChange({ ...e, amount })} label="How much gold" />
					<span className="muted">gold pieces</span>
				</>
			);
		case "days":
			return (
				<>
					<Dice value={e.amount} onChange={(amount) => onChange({ ...e, amount })} label="How many days" />
					<span className="muted">downtime days</span>
				</>
			);
		case "item":
			return (
				<>
					<Dice value={e.qty} onChange={(qty) => onChange({ ...e, qty })} label="How many" />
					<ItemSelect items={refs.items} value={e.itemId} onChange={(itemId) => onChange({ ...e, itemId })} />
				</>
			);
		case "loot":
			return (
				<div className="fx-loot">
					<div className="fx-row">
						<span className="muted">Draw</span>
						<input className="fx-num" type="number" min={1} max={10} value={e.picks} onChange={(ev) => onChange({ ...e, picks: Math.min(10, Math.max(1, Number(ev.target.value) || 1)) })} aria-label="How many draws" />
						<span className="muted">from this table (the last number is how likely each row is):</span>
					</div>
					{e.rows.map((row, i) => {
						const set = (patch: Partial<typeof row>): void => onChange({ ...e, rows: e.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
						return (
							<div className="fx-row" key={i}>
								<Dice value={row.qty} onChange={(qty) => set({ qty })} label="How many" />
								<ItemSelect items={refs.items} value={row.itemId} onChange={(itemId) => set({ itemId })} />
								<input className="fx-num" type="number" min={1} max={100} value={row.weight} onChange={(ev) => set({ weight: Math.min(100, Math.max(1, Number(ev.target.value) || 1)) })} aria-label="How likely" title="How likely: a row with 3 comes up three times as often as a row with 1." />
								<button className="ghost small" onClick={() => onChange({ ...e, rows: e.rows.filter((_, j) => j !== i) })} disabled={e.rows.length === 1} aria-label="Remove row">
									✕
								</button>
							</div>
						);
					})}
					<button className="small" onClick={() => onChange({ ...e, rows: [...e.rows, { itemId: refs.items[0]?.id ?? "", qty: "1", weight: 1 }] })} disabled={e.rows.length >= 30}>
						Add a row
					</button>
				</div>
			);
		case "lore": {
			const entry = refs.entries.find((en) => en.stages.some((s) => s.id === e.stageId));
			return (
				<div className="fx-loot">
					<div className="fx-row">
						<select value={e.stageId} onChange={(ev) => onChange({ ...e, stageId: ev.target.value })}>
							<option value="">Choose an entry and stage…</option>
							{refs.entries.map((en) => (
								<optgroup key={en.id} label={en.title}>
									{en.stages.map((s) => (
										<option key={s.id} value={s.id}>
											{en.title}: {s.label}
										</option>
									))}
								</optgroup>
							))}
						</select>
					</div>
					<label className="check small">
						<input type="checkbox" checked={e.secret} onChange={(ev) => onChange({ ...e, secret: ev.target.checked })} />
						<span>Only this character's player learns it{entry ? "" : " (otherwise the whole party does)"}</span>
					</label>
				</div>
			);
		}
		case "rumour":
			return <span className="muted">One the party has not heard yet, picked at random.</span>;
		case "hex":
			return (
				<>
					<select value={e.mapId} onChange={(ev) => onChange({ ...e, mapId: ev.target.value })}>
						<option value="">Choose a map…</option>
						{refs.maps.map((m) => (
							<option key={m.id} value={m.id}>
								{m.name}
							</option>
						))}
					</select>
					<input className="fx-num" type="number" min={0} max={200} value={e.col} onChange={(ev) => onChange({ ...e, col: Math.max(0, Number(ev.target.value) || 0) })} aria-label="Column" title="Column, as the map editor shows it" />
					<input className="fx-num" type="number" min={0} max={200} value={e.row} onChange={(ev) => onChange({ ...e, row: Math.max(0, Number(ev.target.value) || 0) })} aria-label="Row" title="Row, as the map editor shows it" />
					<select className="fx-short" value={e.stage} onChange={(ev) => onChange({ ...e, stage: Number(ev.target.value) })} aria-label="Becomes">
						{HEX_STAGES.map((name, i) => (i === 0 ? null : <option key={name} value={i}>{name}</option>))}
					</select>
				</>
			);
		case "recipe":
			return <ItemSelect items={refs.recipes} value={e.recipeId} onChange={(recipeId) => onChange({ ...e, recipeId })} none="Choose a recipe…" />;
		case "box":
			return refs.boxes.length || e.boxId ? (
				<ItemSelect items={refs.boxes} value={e.boxId} onChange={(boxId) => onChange({ ...e, boxId })} none="Choose a box not yet handed out…" />
			) : (
				<span className="muted">Make a box on the Puzzles page first, and leave it not handed out.</span>
			);
		case "rep":
			return refs.factions.length ? (
				<>
					<Dice value={e.amount} onChange={(amount) => onChange({ ...e, amount })} label="How much standing" />
					<span className="muted">with</span>
					<ItemSelect items={refs.factions} value={e.factionId} onChange={(factionId) => onChange({ ...e, factionId })} none="Choose a faction…" />
				</>
			) : (
				<span className="muted">Add a faction on the World page first.</span>
			);
		case "heat":
			return (
				<>
					<Dice value={e.amount} onChange={(amount) => onChange({ ...e, amount })} label="How much heat" />
					<span className="muted">heat on the character (a minus cools it)</span>
				</>
			);
		case "contact":
			return refs.contacts.length || e.contactId ? (
				<ItemSelect items={refs.contacts} value={e.contactId} onChange={(contactId) => onChange({ ...e, contactId })} none="Choose someone the party does not know yet…" />
			) : (
				<span className="muted">Write someone up on the World page first, and leave them unknown to the party.</span>
			);
		case "clock":
			return refs.clocks.length ? (
				<>
					<Dice value={e.amount} onChange={(amount) => onChange({ ...e, amount })} label="How many ticks" />
					<span className="muted">on</span>
					<ItemSelect items={refs.clocks} value={e.clockId} onChange={(clockId) => onChange({ ...e, clockId })} none="Choose a clock…" />
				</>
			) : (
				<span className="muted">Start a clock on the World page first.</span>
			);
		case "note":
			return <input value={e.text} onChange={(ev) => onChange({ ...e, text: ev.target.value })} maxLength={500} placeholder="A complication to pick up at the table" />;
	}
}

export function EffectsEditor(props: { value: Effect[]; onChange: (v: Effect[]) => void; refs: Refs; add?: string }): ReactNode {
	const { value, onChange, refs } = props;
	return (
		<div className="fx-list">
			{value.map((e, i) => (
				<div className="fx" key={i}>
					<span className="fx-name">{EFFECT_NAMES[e.type]}</span>
					<div className="fx-body">
						<One effect={e} refs={refs} onChange={(next) => onChange(value.map((x, j) => (j === i ? next : x)))} />
					</div>
					<button className="ghost small" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Remove">
						✕
					</button>
				</div>
			))}
			{value.length < 12 && (
				<select
					className="fx-add"
					value=""
					onChange={(e) => {
						if (e.target.value) onChange([...value, fresh(e.target.value as EffectType, refs)]);
					}}
				>
					<option value="">{props.add ?? "Add something it gives…"}</option>
					{(Object.keys(EFFECT_NAMES) as EffectType[]).map((t) => (
						<option key={t} value={t}>
							{EFFECT_NAMES[t]}
						</option>
					))}
				</select>
			)}
		</div>
	);
}

/** An effect in a few words, for lists. */
export function effectText(e: Effect, refs: Refs): string {
	const item = (id: string): string => refs.items.find((i) => i.id === id)?.name ?? "an item";
	switch (e.type) {
		case "gold":
			return `${e.amount} GP`;
		case "days":
			return `${e.amount} downtime days`;
		case "item":
			return `${e.qty} × ${item(e.itemId)}`;
		case "loot":
			return `${e.picks} from a table of ${e.rows.length}`;
		case "lore":
			return `${e.secret ? "Secret: " : ""}${refs.entries.find((en) => en.stages.some((s) => s.id === e.stageId))?.title ?? "a library entry"}`;
		case "rumour":
			return "A rumour";
		case "hex":
			return `Hex ${e.col},${e.row} becomes ${HEX_STAGES[e.stage]?.toLowerCase() ?? "known"}`;
		case "recipe":
			return `Recipe: ${refs.recipes.find((r) => r.id === e.recipeId)?.name ?? "?"}`;
		case "box":
			return `Puzzle box: ${refs.boxes.find((b) => b.id === e.boxId)?.name ?? "?"}`;
		case "rep":
			return `${e.amount} standing with ${refs.factions.find((f) => f.id === e.factionId)?.name ?? "a faction"}`;
		case "heat":
			return `${e.amount} heat`;
		case "contact":
			return "A new contact";
		case "clock":
			return `${e.amount} on the clock ${refs.clocks.find((k) => k.id === e.clockId)?.name ?? "?"}`;
		case "note":
			return `Note: ${e.text}`;
	}
}
