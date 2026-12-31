// The DM's editors for a downtime activity and for a recipe.

import { type ReactNode, useState } from "react";
import { FACILITIES } from "../../../shared/effects.ts";
import type { Ruleset } from "../../../shared/rulesets.ts";
import { TERRAINS } from "../../../shared/types.ts";
import { api } from "../../../web/api.ts";
import { EffectsEditor, ItemSelect, type Refs, StockEditor } from "../../../web/effects.tsx";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { ErrorLine, Field, Modal, useAction } from "../../../web/ui.tsx";
import { ACTIVITY_KINDS, type Activity, type ActivityView, BANDS, type Band, type Outcome, type Recipe, type RecipeView, blankActivity, blankRecipe } from "../rules.ts";

/** A row of chips, any number of which can be switched on. */
export function Toggles(props: { all: ReadonlyArray<{ id: string; name: string }>; value: string[]; onChange: (v: string[]) => void }): ReactNode {
	return (
		<span className="chips">
			{props.all.map((x) => {
				const on = props.value.includes(x.id);
				return (
					<button key={x.id} type="button" className={on ? "chip on" : "chip"} aria-pressed={on} onClick={() => props.onChange(on ? props.value.filter((v) => v !== x.id) : [...props.value, x.id])}>
						{x.name}
					</button>
				);
			})}
		</span>
	);
}

function DeleteRow(props: { what: string; busy: boolean; onDelete: () => void; children: ReactNode }): ReactNode {
	const [confirming, setConfirming] = useState(false);
	return (
		<div className="row">
			{confirming ? (
				<>
					<span className="error small">Delete {props.what}?</span>
					<button className="danger small" disabled={props.busy} onClick={props.onDelete}>
						Yes, delete
					</button>
				</>
			) : (
				<button className="ghost small" onClick={() => setConfirming(true)}>
					Delete…
				</button>
			)}
			<span className="spacer" />
			{props.children}
		</div>
	);
}

export function ActivityEditor(props: { activity?: ActivityView; refs: Refs; rules: Ruleset; onClose: () => void; onDone: () => Promise<void> }): ReactNode {
	const { base } = useCampaign();
	const action = useAction();
	const a = props.activity;
	const [name, setName] = useState(a?.name ?? "");
	const [enabled, setEnabled] = useState(a?.enabled ?? true);
	const [def, setDef] = useState<Activity>(a?.def ?? blankActivity());
	const set = (patch: Partial<Activity>): void => setDef((d) => ({ ...d, ...patch }));
	const setOutcome = (i: number, patch: Partial<Outcome>): void => set({ outcomes: def.outcomes.map((o, j) => (j === i ? { ...o, ...patch } : o)) });
	const rollable = [...props.rules.skills, ...props.rules.tools];
	const check = def.roll.type === "check" ? def.roll : null;

	const setRoll = (type: Activity["roll"]["type"]): void => {
		// Changing how it is decided reshapes the outcomes to match.
		if (type === "check") {
			set({
				roll: { type, options: [], dc: 12 },
				outcomes: def.outcomes.slice(0, 4).map((o, i) => ({ ...o, band: (["success", "fail", "great", "bad"] as Band[])[i]! })),
			});
		} else if (type === "none") set({ roll: { type }, outcomes: def.outcomes.slice(0, 1).map((o) => ({ ...o, band: null })) });
		else set({ roll: { type }, outcomes: def.outcomes.map((o) => ({ ...o, band: null })) });
	};
	const addOutcome = (): void => {
		const used = new Set(def.outcomes.map((o) => o.band));
		const band = check ? (BANDS.find((b) => !used.has(b.id))?.id ?? "success") : null;
		let n = def.outcomes.length + 1;
		while (def.outcomes.some((o) => o.id === `o${n}`)) n++;
		set({ outcomes: [...def.outcomes, { id: `o${n}`, band, weight: 1, label: "", text: "", effects: [] }] });
	};
	const save = (): Promise<boolean> => action.run(async () => (await api(a ? "PATCH" : "POST", a ? `${base}/activities/${a.id}` : `${base}/activities`, { name, enabled, def }), await props.onDone()));

	return (
		<Modal title={a ? `Edit: ${a.name}` : "New downtime activity"} onClose={props.onClose} wide>
			<div className="two">
				<Field label="What it is called">
					<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus placeholder="Forage in the woods" />
				</Field>
				<Field label="Kind">
					<select value={def.kind} onChange={(e) => set({ kind: e.target.value as Activity["kind"] })}>
						{ACTIVITY_KINDS.map((k) => (
							<option key={k.id} value={k.id}>
								{k.name}
							</option>
						))}
					</select>
				</Field>
			</div>
			<Field label="What players read before choosing it">
				<textarea rows={2} value={def.summary} onChange={(e) => set({ summary: e.target.value })} maxLength={600} />
			</Field>
			{def.kind === "research" && <p className="note">Research: the player picks a library entry the party knows. A success reveals that entry's next stage, if you gave the stage a research difficulty in the Library (that difficulty is used in place of the one below).</p>}

			<h4>Where it can be done</h4>
			<Field label="Only on this land" hint="None chosen: anywhere.">
				<Toggles all={TERRAINS.filter((t) => t.id !== "unknown")} value={def.where.terrains} onChange={(terrains) => set({ where: { ...def.where, terrains } })} />
			</Field>
			<Field label="Only where there is" hint="A place the party has found in its hex, or a bastion there, must offer all of these.">
				<Toggles all={FACILITIES} value={def.where.facilities} onChange={(facilities) => set({ where: { ...def.where, facilities } })} />
			</Field>

			<h4>What it costs</h4>
			<div className="two">
				<Field label="Downtime days">
					<input type="number" min={0} max={365} value={def.cost.days} onChange={(e) => set({ cost: { ...def.cost, days: Math.max(0, Number(e.target.value) || 0) } })} />
				</Field>
				<Field label="Gold pieces">
					<input type="number" min={0} value={def.cost.gold} onChange={(e) => set({ cost: { ...def.cost, gold: Math.max(0, Number(e.target.value) || 0) } })} />
				</Field>
			</div>
			<Field label="Things used up">
				<StockEditor value={def.cost.items} onChange={(items) => set({ cost: { ...def.cost, items } })} items={props.refs.items} add="Add an item it uses up" />
			</Field>

			<h4>How it is decided</h4>
			<div className="two">
				<Field label="What is rolled">
					<select value={def.roll.type} onChange={(e) => setRoll(e.target.value as Activity["roll"]["type"])}>
						<option value="check">A d20 check against a difficulty</option>
						<option value="table">A random row of a table</option>
						<option value="none">Nothing: it simply happens</option>
					</select>
				</Field>
				<Field label="Who applies the result">
					<select value={def.settle} onChange={(e) => set({ settle: e.target.value as Activity["settle"] })}>
						<option value="auto">It happens at once (you can undo it)</option>
						<option value="dm">You choose the outcome from your inbox</option>
					</select>
				</Field>
			</div>
			{check && (
				<>
					<Field label="Difficulty (DC)" hint="Beat it by 5 for a great success; miss by 5 for a bad failure. Players are not shown this before rolling.">
						<input type="number" min={1} max={40} value={check.dc} onChange={(e) => set({ roll: { ...check, dc: Math.max(1, Math.min(40, Number(e.target.value) || 1)) } })} />
					</Field>
					<Field label="Skills and tools that may be rolled" hint="None chosen: the player may argue for any.">
						<span className="chips">
							{check.options.map((id) => (
								<button key={id} type="button" className="chip on" onClick={() => set({ roll: { ...check, options: check.options.filter((o) => o !== id) } })} title="Remove">
									{rollable.find((r) => r.id === id)?.name ?? id} ✕
								</button>
							))}
							<select className="fx-short" value="" onChange={(e) => e.target.value && set({ roll: { ...check, options: [...check.options, e.target.value] } })}>
								<option value="">Add…</option>
								{rollable
									.filter((r) => !check.options.includes(r.id))
									.map((r) => (
										<option key={r.id} value={r.id}>
											{r.name}
										</option>
									))}
							</select>
						</span>
					</Field>
				</>
			)}
			<label className="check">
				<input type="checkbox" checked={def.repeat} onChange={(e) => set({ repeat: e.target.checked })} />
				<span>Can be done several times in one go (each rolled on its own)</span>
			</label>
			{props.refs.factions.length > 0 && (
				<Field label="Only for someone with standing" hint="Players are not offered work for a faction the party has not heard of.">
					<span className="row tight">
						<select value={def.gate?.factionId ?? ""} onChange={(e) => set({ gate: e.target.value ? { factionId: e.target.value, rank: 0 } : null })}>
							<option value="">Anyone may do this</option>
							{props.refs.factions.map((f) => (
								<option key={f.id} value={f.id}>
									{f.name}
								</option>
							))}
						</select>
						{def.gate && (
							<select value={def.gate.rank} onChange={(e) => set({ gate: { factionId: def.gate!.factionId, rank: Number(e.target.value) } })} aria-label="Rank needed">
								{(props.refs.factions.find((f) => f.id === def.gate!.factionId)?.ranks ?? []).map((r, i) => (
									<option key={i} value={i}>
										{r.name} or higher
									</option>
								))}
							</select>
						)}
					</span>
				</Field>
			)}
			<label className="check">
				<input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
				<span>Offered to players</span>
			</label>

			<h4>What can come of it</h4>
			{def.outcomes.map((o, i) => (
				<div className="outcome" key={o.id}>
					<div className="row">
						{check && (
							<select value={o.band ?? "success"} onChange={(e) => setOutcome(i, { band: e.target.value as Band })} aria-label="Which result">
								{BANDS.map((b) => (
									<option key={b.id} value={b.id}>
										{b.name}
									</option>
								))}
							</select>
						)}
						{def.roll.type === "table" && <input className="fx-num" type="number" min={1} max={100} value={o.weight} onChange={(e) => setOutcome(i, { weight: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })} title="How likely: a row with 3 comes up three times as often as a row with 1." aria-label="How likely" />}
						<input value={o.label} onChange={(e) => setOutcome(i, { label: e.target.value })} maxLength={60} placeholder={def.settle === "dm" ? "Name on your ruling button" : "Your name for it (optional)"} />
						<button className="ghost small" disabled={def.outcomes.length === 1} onClick={() => set({ outcomes: def.outcomes.filter((_, j) => j !== i) })} aria-label="Remove this outcome">
							✕
						</button>
					</div>
					<textarea rows={2} value={o.text} onChange={(e) => setOutcome(i, { text: e.target.value })} maxLength={1000} placeholder="What the player reads" />
					<EffectsEditor value={o.effects} onChange={(effects) => setOutcome(i, { effects })} refs={props.refs} />
				</div>
			))}
			{def.roll.type !== "none" && def.outcomes.length < 8 && (
				<button className="small" onClick={addOutcome}>
					Add an outcome
				</button>
			)}
			{check && <p className="field-hint">An activity with no "great success" uses its success for one, and with no "bad failure" uses its failure.</p>}

			<ErrorLine error={action.error} />
			{a ? (
				<DeleteRow what={a.name} busy={action.busy} onDelete={() => action.run(async () => (await api("DELETE", `${base}/activities/${a.id}`), await props.onDone()))}>
					<button onClick={props.onClose}>Cancel</button>
					<button className="primary" disabled={action.busy || !name.trim()} onClick={save}>
						Save
					</button>
				</DeleteRow>
			) : (
				<div className="row">
					<span className="spacer" />
					<button onClick={props.onClose}>Cancel</button>
					<button className="primary" disabled={action.busy || !name.trim()} onClick={save}>
						Create
					</button>
				</div>
			)}
		</Modal>
	);
}

export function RecipeEditor(props: { recipe?: RecipeView; refs: Refs; rules: Ruleset; onClose: () => void; onDone: () => Promise<void> }): ReactNode {
	const { base } = useCampaign();
	const action = useAction();
	const r = props.recipe;
	const [name, setName] = useState(r?.name ?? "");
	const [known, setKnown] = useState(r?.known ?? true);
	const [def, setDef] = useState<Recipe>(r ? { itemId: r.makes.itemId, qty: r.makes.qty, ingredients: r.ingredients.map((i) => ({ itemId: i.itemId, qty: i.qty })), tool: r.tool, facility: r.facility, days: r.days, gold: r.gold, note: r.note } : blankRecipe());
	const set = (patch: Partial<Recipe>): void => setDef((d) => ({ ...d, ...patch }));
	const save = (): Promise<boolean> => action.run(async () => (await api(r ? "PATCH" : "POST", r ? `${base}/recipes/${r.id}` : `${base}/recipes`, { name, known, def }), await props.onDone()));
	const buttons = (
		<>
			<button onClick={props.onClose}>Cancel</button>
			<button className="primary" disabled={action.busy || !name.trim() || !def.itemId} onClick={save}>
				{r ? "Save" : "Create"}
			</button>
		</>
	);

	return (
		<Modal title={r ? `Edit: ${r.name}` : "New recipe"} onClose={props.onClose} wide>
			<Field label="What it is called">
				<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus placeholder="Brew a healing draught" />
			</Field>
			<div className="two">
				<Field label="It makes">
					<ItemSelect items={props.refs.items} value={def.itemId} onChange={(itemId) => set({ itemId })} />
				</Field>
				<Field label="How many">
					<input type="number" min={1} max={99} value={def.qty} onChange={(e) => set({ qty: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })} />
				</Field>
			</div>
			<Field label="Ingredients" hint="Taken from the maker when the work begins.">
				<StockEditor value={def.ingredients} onChange={(ingredients) => set({ ingredients })} items={props.refs.items} add="Add an ingredient" />
			</Field>
			<div className="two">
				<Field label="Tool the maker must be able to use">
					<select value={def.tool} onChange={(e) => set({ tool: e.target.value })}>
						<option value="">None</option>
						{props.rules.tools.map((t) => (
							<option key={t.id} value={t.id}>
								{t.name}
							</option>
						))}
					</select>
				</Field>
				<Field label="Must be done where there is">
					<select value={def.facility} onChange={(e) => set({ facility: e.target.value })}>
						<option value="">Anywhere</option>
						{FACILITIES.map((f) => (
							<option key={f.id} value={f.id}>
								{f.name}
							</option>
						))}
					</select>
				</Field>
				<Field label="Days of work">
					<input type="number" min={1} max={365} value={def.days} onChange={(e) => set({ days: Math.max(1, Number(e.target.value) || 1) })} />
				</Field>
				<Field label="Gold for materials">
					<input type="number" min={0} value={def.gold} onChange={(e) => set({ gold: Math.max(0, Number(e.target.value) || 0) })} />
				</Field>
			</div>
			<Field label="A note players read (optional)">
				<input value={def.note} onChange={(e) => set({ note: e.target.value })} maxLength={600} />
			</Field>
			<label className="check">
				<input type="checkbox" checked={known} onChange={(e) => setKnown(e.target.checked)} />
				<span>The party knows this recipe (untick to keep it as something to be found)</span>
			</label>
			<ErrorLine error={action.error} />
			{r ? (
				<DeleteRow what={r.name} busy={action.busy} onDelete={() => action.run(async () => (await api("DELETE", `${base}/recipes/${r.id}`), await props.onDone()))}>
					{buttons}
				</DeleteRow>
			) : (
				<div className="row">
					<span className="spacer" />
					{buttons}
				</div>
			)}
		</Modal>
	);
}
