// The DM's editor for a puzzle box: its layers, what each needs before it can be tried,
// its puzzle, its hints and what opening it gives.

import { type ReactNode, useState } from "react";
import { api } from "../../../web/api.ts";
import { EffectsEditor, ItemSelect, type Refs } from "../../../web/effects.tsx";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { ErrorLine, Field, Modal, useAction } from "../../../web/ui.tsx";
import { type BoxView, KIND_NAMES, type Layer, REQUIREMENT_HINTS, REQUIREMENT_NAMES, type Requirement, type RequirementType, blankLayer } from "../rules.ts";
import { KindSettings, blankConfig } from "./kinds.tsx";

function freshNeed(type: RequirementType, refs: Refs, day: number): Requirement {
	switch (type) {
		case "item":
			return { type, itemId: refs.items[0]?.id ?? "", consume: true, clue: "" };
		case "lore":
			return { type, entryId: refs.entries[0]?.id ?? "", clue: "" };
		case "hex":
			return { type, mapId: refs.maps[0]?.id ?? "", col: 0, row: 0, clue: "" };
		case "word":
			return { type, words: [], clue: "" };
		case "date":
			return { type, day: day + 7, clue: "" };
		case "partner":
			return { type, clue: "" };
	}
}

function NeedEditor(props: { need: Requirement; onChange: (n: Requirement) => void; onRemove: () => void; refs: Refs; day: number }): ReactNode {
	const { need: n, onChange, refs } = props;
	const [words, setWords] = useState(n.type === "word" ? n.words.join(", ") : "");
	return (
		<div className="outcome">
			<div className="row">
				<b className="grow">{REQUIREMENT_NAMES[n.type]}</b>
				<button className="ghost small" onClick={props.onRemove} aria-label="Remove">
					✕
				</button>
			</div>
			{n.type === "item" && (
				<>
					<ItemSelect items={refs.items} value={n.itemId} onChange={(itemId) => onChange({ ...n, itemId })} />
					<label className="check small">
						<input type="checkbox" checked={n.consume} onChange={(e) => onChange({ ...n, consume: e.target.checked })} />
						<span>The box keeps it</span>
					</label>
				</>
			)}
			{n.type === "lore" && <ItemSelect items={refs.entries.map((e) => ({ id: e.id, name: e.title }))} value={n.entryId} onChange={(entryId) => onChange({ ...n, entryId })} none="Choose a library entry…" />}
			{n.type === "hex" && (
				<div className="row">
					<ItemSelect items={refs.maps} value={n.mapId} onChange={(mapId) => onChange({ ...n, mapId })} none="Choose a map…" />
					<input className="fx-num" type="number" min={0} max={200} value={n.col} onChange={(e) => onChange({ ...n, col: Math.max(0, Number(e.target.value) || 0) })} aria-label="Column" title="Column, as the map editor shows it" />
					<input className="fx-num" type="number" min={0} max={200} value={n.row} onChange={(e) => onChange({ ...n, row: Math.max(0, Number(e.target.value) || 0) })} aria-label="Row" title="Row, as the map editor shows it" />
				</div>
			)}
			{n.type === "word" && (
				<input
					value={words}
					onChange={(e) => {
						setWords(e.target.value);
						onChange({
							...n,
							words: e.target.value
								.split(",")
								.map((w) => w.trim())
								.filter(Boolean),
						});
					}}
					placeholder="The word, and any other spellings you accept, with commas between"
				/>
			)}
			{n.type === "date" && (
				<label className="row small">
					Opens once the campaign reaches day
					<input className="fx-num wide-num" type="number" min={0} value={n.day} onChange={(e) => onChange({ ...n, day: Math.max(0, Number(e.target.value) || 0) })} />
					<span className="muted">(today is day {props.day})</span>
				</label>
			)}
			<input value={n.clue} onChange={(e) => onChange({ ...n, clue: e.target.value })} maxLength={300} placeholder={`What the player is told. Left empty: "${REQUIREMENT_HINTS[n.type]}"`} />
		</div>
	);
}

function LayerEditor(props: { layer: Layer; index: number; count: number; onChange: (l: Layer) => void; onRemove: () => void; onMove: (by: number) => void; refs: Refs; day: number }): ReactNode {
	const { base } = useCampaign();
	const { layer, onChange, refs } = props;
	const action = useAction();
	const [open, setOpen] = useState(props.count === 1);
	const [level, setLevel] = useState(1);
	const [version, setVersion] = useState(0);
	const [hints, setHints] = useState(layer.hints.join("\n"));
	const kind = KIND_NAMES.find((k) => k.id === layer.kind);
	const set = (patch: Partial<Layer>): void => onChange({ ...layer, ...patch });
	const guesses = kind?.guesses || (layer.kind === "rings" && (layer.config as { showKey?: boolean }).showKey === false);

	return (
		<div className="card layer-edit">
			<div className="row">
				<button className="ghost grow layer-head" onClick={() => setOpen(!open)} aria-expanded={open}>
					{open ? "▾" : "▸"} Layer {props.index + 1}
					{layer.title ? `: ${layer.title}` : ""} <span className="muted small">{kind?.name}</span>
				</button>
				<button className="ghost small" disabled={props.index === 0} onClick={() => props.onMove(-1)} aria-label="Move up" title="Nearer the outside">
					↑
				</button>
				<button className="ghost small" disabled={props.index === props.count - 1} onClick={() => props.onMove(1)} aria-label="Move down" title="Deeper in">
					↓
				</button>
				<button className="ghost small" disabled={props.count === 1} onClick={props.onRemove} aria-label="Remove this layer">
					✕
				</button>
			</div>
			{open && (
				<>
					<Field label="Its name (optional)">
						<input value={layer.title} onChange={(e) => set({ title: e.target.value })} maxLength={80} placeholder="The lid, the inner cage…" />
					</Field>
					<Field label="What the player reads on reaching it">
						<textarea rows={2} value={layer.intro} onChange={(e) => set({ intro: e.target.value })} maxLength={4000} />
					</Field>

					<h4>What it needs before it can be tried</h4>
					<p className="field-hint">Keys that tie the box to the rest of the campaign. The player is told only the clue you write.</p>
					{layer.requirements.map((need, i) => (
						<NeedEditor key={`${i}.${need.type}`} need={need} refs={refs} day={props.day} onChange={(n) => set({ requirements: layer.requirements.map((x, j) => (j === i ? n : x)) })} onRemove={() => set({ requirements: layer.requirements.filter((_, j) => j !== i) })} />
					))}
					{layer.requirements.length < 6 && (
						<select className="fx-add" value="" onChange={(e) => e.target.value && set({ requirements: [...layer.requirements, freshNeed(e.target.value as RequirementType, refs, props.day)] })}>
							<option value="">Add something it needs…</option>
							{(Object.keys(REQUIREMENT_NAMES) as RequirementType[]).map((t) => (
								<option key={t} value={t}>
									{REQUIREMENT_NAMES[t]}
								</option>
							))}
						</select>
					)}

					<h4>The puzzle</h4>
					<Field label="Kind" hint={kind?.blurb}>
						<select
							value={layer.kind}
							onChange={(e) => {
								set({ kind: e.target.value, config: blankConfig(e.target.value) });
								setVersion(version + 1);
							}}
						>
							{KIND_NAMES.map((k) => (
								<option key={k.id} value={k.id}>
									{k.name}
								</option>
							))}
						</select>
					</Field>
					<div className="row">
						<span className="small grow">Or have one made for you:</span>
						<select className="fx-short" value={level} onChange={(e) => setLevel(Number(e.target.value))} aria-label="How hard">
							<option value={1}>Easy</option>
							<option value={2}>Middling</option>
							<option value={3}>Hard</option>
						</select>
						<button
							className="small"
							disabled={action.busy}
							onClick={() =>
								action.run(async () => {
									set({ config: (await api<{ config: unknown }>("POST", `${base}/puzzles/sample`, { kind: layer.kind, level })).config });
									setVersion(version + 1);
								})
							}
						>
							Make one
						</button>
					</div>
					<ErrorLine error={action.error} />
					<div className="kind-settings" key={version}>
						<KindSettings kind={layer.kind} config={layer.config} onChange={(config) => set({ config })} />
					</div>

					<h4>Hints and wrong guesses</h4>
					<Field label="Your hints, one to a line" hint="Given in order. When they run out, the puzzle gives its own (a letter of the word, the next rune to press).">
						<textarea
							rows={2}
							value={hints}
							onChange={(e) => {
								setHints(e.target.value);
								set({
									hints: e.target.value
										.split("\n")
										.map((h) => h.trim())
										.filter(Boolean),
								});
							}}
						/>
					</Field>
					<div className="two">
						<Field label="A hint costs (downtime days)" hint="0: hints are free.">
							<input type="number" min={0} max={30} value={layer.hintDays} onChange={(e) => set({ hintDays: Math.max(0, Math.min(30, Number(e.target.value) || 0)) })} />
						</Field>
						{guesses && (
							<Field label="Seizes after this many wrong guesses" hint="0: never.">
								<input type="number" min={0} max={50} value={layer.jam.tries} onChange={(e) => set({ jam: { ...layer.jam, tries: Math.max(0, Math.min(50, Number(e.target.value) || 0)) } })} />
							</Field>
						)}
						{guesses && layer.jam.tries > 0 && (
							<Field label="And stays seized for (minutes)" hint="Real minutes. You can free it at any time.">
								<input type="number" min={1} max={1440} value={layer.jam.minutes} onChange={(e) => set({ jam: { ...layer.jam, minutes: Math.max(1, Math.min(1440, Number(e.target.value) || 1)) } })} />
							</Field>
						)}
					</div>

					<h4>What opening it gives</h4>
					<Field label="What the player reads when it opens">
						<textarea rows={2} value={layer.rewardText} onChange={(e) => set({ rewardText: e.target.value })} maxLength={2000} />
					</Field>
					<EffectsEditor value={layer.reward} onChange={(reward) => set({ reward })} refs={refs} />
				</>
			)}
		</div>
	);
}

export function BoxEditor(props: { box?: BoxView; refs: Refs; day: number; onClose: () => void; onDone: (id: string) => void | Promise<void>; onGone?: () => void }): ReactNode {
	const { base } = useCampaign();
	const action = useAction();
	const box = props.box;
	const [name, setName] = useState(box?.name ?? "");
	const [description, setDescription] = useState(box?.description ?? "");
	const [inside, setInside] = useState(box?.dm?.inside ?? "");
	const [dmNotes, setDmNotes] = useState(box?.dm?.dmNotes ?? "");
	// Each layer keeps a key of its own so that moving one does not muddle what is typed in another.
	const [layers, setLayers] = useState<Array<{ key: number; layer: Layer }>>((box?.dm?.def.layers ?? [blankLayer()]).map((layer, key) => ({ key, layer })));
	const [nextKey, setNextKey] = useState(layers.length);
	const [confirming, setConfirming] = useState(false);

	const save = (): Promise<boolean> =>
		action.run(async () => {
			const body = { name, description, inside, dmNotes, layers: layers.map((l) => l.layer) };
			if (box) {
				await api("PATCH", `${base}/puzzles/${box.id}`, body);
				await props.onDone(box.id);
			} else await props.onDone((await api<{ id: string }>("POST", `${base}/puzzles`, body)).id);
		});
	const move = (i: number, by: number): void => {
		const next = [...layers];
		const [it] = next.splice(i, 1);
		next.splice(i + by, 0, it!);
		setLayers(next);
	};

	return (
		<Modal title={box ? `Edit ${box.name}` : "Build a puzzle box"} onClose={props.onClose} wide>
			{box && box.opened > 0 && <p className="note">Layers already open stay open. Any layer still shut starts again when you save.</p>}
			<div className="two">
				<Field label="What it is called">
					<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus placeholder="The Assayer's Casket" />
				</Field>
				<Field label="What it looks like">
					<input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} placeholder="Brass, heavier than it looks." />
				</Field>
			</div>
			<p className="muted small">A box is opened from the outside in: layer 1 first. Each layer has its own puzzle, and can give something as it opens.</p>
			{layers.map((l, i) => (
				<LayerEditor key={l.key} layer={l.layer} index={i} count={layers.length} refs={props.refs} day={props.day} onChange={(layer) => setLayers(layers.map((x) => (x.key === l.key ? { ...x, layer } : x)))} onRemove={() => setLayers(layers.filter((x) => x.key !== l.key))} onMove={(by) => move(i, by)} />
			))}
			{layers.length < 8 && (
				<button
					className="small"
					onClick={() => {
						setLayers([...layers, { key: nextKey, layer: blankLayer() }]);
						setNextKey(nextKey + 1);
					}}
				>
					Add a layer
				</button>
			)}
			<Field label="What is inside, once every layer is open" hint="Shown to whoever opens it.">
				<textarea rows={3} value={inside} onChange={(e) => setInside(e.target.value)} maxLength={8000} />
			</Field>
			<Field label="Your own notes" hint="Never shown to players.">
				<textarea rows={2} value={dmNotes} onChange={(e) => setDmNotes(e.target.value)} maxLength={8000} />
			</Field>
			<ErrorLine error={action.error} />
			<div className="row">
				{box &&
					(confirming ? (
						<>
							<span className="error small">Delete this box for good?</span>
							<button className="danger small" disabled={action.busy} onClick={() => action.run(async () => (await api("DELETE", `${base}/puzzles/${box.id}`), props.onGone?.()))}>
								Yes, delete
							</button>
						</>
					) : (
						<button className="ghost small" onClick={() => setConfirming(true)}>
							Delete…
						</button>
					))}
				<span className="spacer" />
				<button onClick={props.onClose}>Cancel</button>
				<button className="primary" disabled={action.busy || !name.trim()} onClick={save}>
					{box ? "Save" : "Create"}
				</button>
			</div>
		</Modal>
	);
}
