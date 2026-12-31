// The party: who the characters are, what each carries, the shared stash, and (for the
// DM) the calendar, the list of items that exist and the button that hands things out.

import { type ReactNode, useState } from "react";
import type { Calendar } from "../../../shared/calendar.ts";
import type { Effect } from "../../../shared/effects.ts";
import { type Ruleset, type RulesetOverrides, resolveRuleset } from "../../../shared/rulesets.ts";
import { api, sendForm, useLoad } from "../../../web/api.ts";
import { EffectsEditor, type Refs, useRefs } from "../../../web/effects.tsx";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { Empty, ErrorLine, Field, Modal, useAction } from "../../../web/ui.tsx";
import { type CharacterView, type Held, ITEM_KINDS, type ItemView, type PartyView, showBonus } from "../rules.ts";

export const useRuleset = (): Ruleset => {
	const { campaign } = useCampaign();
	return resolveRuleset(campaign.ruleset, (campaign.rulesetOverrides ?? {}) as RulesetOverrides);
};

export function Portrait(props: { character: { name: string; portraitFileId: string | null }; size?: "big" }): ReactNode {
	const { base } = useCampaign();
	const cls = `portrait${props.size ? " big" : ""}`;
	return props.character.portraitFileId ? <img className={cls} src={`${base}/files/${props.character.portraitFileId}`} alt="" /> : <div className={`${cls} blank`}>{props.character.name.slice(0, 1).toUpperCase()}</div>;
}

type Dialog =
	| { type: "new" }
	| { type: "edit"; character: CharacterView }
	| { type: "give"; from: CharacterView; item?: Held }
	| { type: "take"; item?: Held }
	| { type: "grant"; character: CharacterView }
	| { type: "time" }
	| { type: "calendar" }
	| { type: "item"; item?: ItemView };

export function PartyPage(props: { characterId?: string }): ReactNode {
	const { base, campaign, isDm, user } = useCampaign();
	const party = useLoad<PartyView>(`${base}/party`, ["character.", "calendar.", "downtime.", "project.", "stash.", "puzzle.", "heat.", "member."]);
	const refs = useRefs(base, isDm);
	const rules = useRuleset();
	const [open, setOpen] = useState<string | null>(props.characterId ?? null);
	const [dialog, setDialog] = useState<Dialog | null>(null);
	const action = useAction();

	if (!party.data) return party.loading ? <p className="muted">Calling the roll…</p> : <ErrorLine error={party.error?.message ?? "The party could not be loaded."} />;
	const p = party.data;
	const canWrite = campaign.role !== "spectator";
	/** Characters this person may act for. */
	const mine = p.characters.filter((ch) => ch.full && (ch.mine || isDm));
	const shown = p.characters.find((ch) => ch.id === open && ch.full) ?? (mine.length === 1 && !isDm ? mine[0] : undefined);
	const done = async (): Promise<void> => {
		setDialog(null);
		await party.reload();
		refs.reload();
	};
	const nameOf = (id: string): string => rules.skills.find((s) => s.id === id)?.name ?? rules.tools.find((t) => t.id === id)?.name ?? id;

	return (
		<div className="party">
			<div className="row wrap">
				<div className="grow">
					<h1>The party</h1>
					<p className="muted date-line">
						{p.date}
						{p.season && <span className="chip quiet">{p.season}</span>}
					</p>
				</div>
				{isDm && (
					<>
						<button onClick={() => setDialog({ type: "time" })}>Time passes…</button>
						<button className="ghost" onClick={() => setDialog({ type: "calendar" })}>
							Calendar
						</button>
					</>
				)}
				{canWrite && (
					<button className="primary" onClick={() => setDialog({ type: "new" })}>
						New character
					</button>
				)}
			</div>

			{p.characters.length === 0 && <Empty>No characters yet. {canWrite ? "Add yours with the button above: a name is enough to start." : ""}</Empty>}
			<div className="char-grid">
				{p.characters.map((ch) => (
					<button key={ch.id} className={`char-card${shown?.id === ch.id ? " on" : ""}`} onClick={() => ch.full && setOpen(shown?.id === ch.id ? null : ch.id)} disabled={!ch.full} title={ch.full ? "Open the sheet" : `${ch.ownerName}'s character`}>
						<Portrait character={ch} />
						<span className="grow">
							<b>{ch.name}</b>
							<span className="muted small">
								{ch.class ? `${ch.class} ${ch.level}` : `Level ${ch.level}`} · {ch.ownerId === user.id ? "yours" : ch.ownerName}
							</span>
							{ch.full && (
								<span className="chips">
									<span className="chip">{ch.full.gold} GP</span>
									<span className="chip">
										{ch.full.days} downtime day{ch.full.days === 1 ? "" : "s"}
									</span>
									{ch.full.pending && <span className="chip on">{isDm ? "Changes to approve" : "Waiting for the DM"}</span>}
								</span>
							)}
						</span>
					</button>
				))}
			</div>

			{shown?.full && (
				<section className="card sheet">
					<div className="row">
						<Portrait character={shown} size="big" />
						<div className="grow">
							<h2>{shown.name}</h2>
							<p className="muted">
								{shown.class ? `${shown.class}, level ${shown.level}` : `Level ${shown.level}`} · played by {shown.ownerName}
							</p>
						</div>
						{canWrite && (
							<>
								{isDm && <button onClick={() => setDialog({ type: "grant", character: shown })}>Give or take…</button>}
								<button onClick={() => setDialog({ type: "edit", character: shown })}>Edit</button>
							</>
						)}
					</div>

					{shown.full.pending && (
						<div className="pending">
							<b>{isDm ? "Asked for, not yet in force:" : "Waiting for your DM to approve:"}</b> <PendingText pending={shown.full.pending} nameOf={nameOf} />
							{isDm && (
								<span className="row">
									<button className="primary small" disabled={action.busy} onClick={() => action.run(async () => (await api("POST", `${base}/characters/${shown.id}/review`, { approve: true }), await done()))}>
										Approve
									</button>
									<button className="small" disabled={action.busy} onClick={() => action.run(async () => (await api("POST", `${base}/characters/${shown.id}/review`, { approve: false }), await done()))}>
										Turn down
									</button>
								</span>
							)}
						</div>
					)}
					<ErrorLine error={action.error} />

					<div className="two sheet-cols">
						<div>
							<h4>Skills</h4>
							<Bonuses of={shown.full.sheet.skills} nameOf={nameOf} none="None written down. Anything not listed rolls at +0." />
							<h4>Tools</h4>
							<Bonuses of={shown.full.sheet.tools} nameOf={nameOf} none="None. Crafting needs the right tool." />
							{shown.full.sheet.languages && (
								<>
									<h4>Languages</h4>
									<p>{shown.full.sheet.languages}</p>
								</>
							)}
							{shown.full.notes && (
								<>
									<h4>Notes</h4>
									<p className="pre">{shown.full.notes}</p>
								</>
							)}
						</div>
						<div>
							<h4>Pack</h4>
							<p>
								<b>{shown.full.gold}</b> gold pieces · <b>{shown.full.days}</b> downtime day{shown.full.days === 1 ? "" : "s"} to spend
							</p>
							<ItemList items={shown.full.items} none="Nothing carried." action={canWrite ? "Give" : undefined} onAction={(item) => setDialog({ type: "give", from: shown, item })} />
							{canWrite && shown.full.gold > 0 && (
								<button className="small" onClick={() => setDialog({ type: "give", from: shown })}>
									Give gold…
								</button>
							)}
						</div>
					</div>
				</section>
			)}

			<section className="card">
				<div className="row">
					<h2 className="grow">The party's stash</h2>
					<span className="chip">{p.stash.gold} GP</span>
					{canWrite && mine.length > 0 && p.stash.gold > 0 && (
						<button className="small" onClick={() => setDialog({ type: "take" })}>
							Take gold…
						</button>
					)}
				</div>
				<p className="muted small">What the party holds in common. Anyone may put things in or take them out.</p>
				<ItemList items={p.stash.items} none="The stash is empty." action={canWrite && mine.length > 0 ? "Take" : undefined} onAction={(item) => setDialog({ type: "take", item })} />
			</section>

			{isDm && p.catalog && (
				<section className="card">
					<div className="row">
						<h2 className="grow">Items in this campaign</h2>
						<button className="small" onClick={() => setDialog({ type: "item" })}>
							New item
						</button>
					</div>
					<p className="muted small">Everything that can be found, made, carried or fitted into a puzzle box. Players see an item only once somebody holds it.</p>
					{p.catalog.length === 0 && <Empty>No items yet. The Downtime page can add a starter set.</Empty>}
					<ul className="item-list">
						{p.catalog.map((item) => (
							<li key={item.id}>
								<span className="grow">
									<b>{item.name}</b> <span className="chip quiet">{item.kind}</span>
									{item.value > 0 && <span className="muted small"> {item.value} GP</span>}
									{item.description && <span className="muted small item-text">{item.description}</span>}
								</span>
								<button className="ghost small" onClick={() => setDialog({ type: "item", item })}>
									Edit
								</button>
							</li>
						))}
					</ul>
				</section>
			)}

			{dialog?.type === "new" && <CharacterForm rules={rules} onClose={() => setDialog(null)} onDone={done} />}
			{dialog?.type === "edit" && <CharacterForm rules={rules} character={dialog.character} onClose={() => setDialog(null)} onDone={done} onGone={() => (setOpen(null), done())} />}
			{dialog?.type === "give" && <GiveForm party={p} from={dialog.from} item={dialog.item} onClose={() => setDialog(null)} onDone={done} />}
			{dialog?.type === "take" && <TakeForm party={p} mine={mine} item={dialog.item} onClose={() => setDialog(null)} onDone={done} />}
			{dialog?.type === "grant" && <GrantForm character={dialog.character} refs={refs} onClose={() => setDialog(null)} onDone={done} />}
			{dialog?.type === "time" && <TimeForm party={p} onClose={() => setDialog(null)} onDone={done} />}
			{dialog?.type === "calendar" && <CalendarForm calendar={p.calendar} day={p.day} onClose={() => setDialog(null)} onDone={done} />}
			{dialog?.type === "item" && <ItemForm item={dialog.item} onClose={() => setDialog(null)} onDone={done} />}
		</div>
	);
}

export function PendingText(props: { pending: NonNullable<NonNullable<CharacterView["full"]>["pending"]>; nameOf: (id: string) => string }): ReactNode {
	const { pending, nameOf } = props;
	const list = (r: Record<string, number>): string =>
		Object.entries(r)
			.map(([id, n]) => `${nameOf(id)} ${showBonus(n)}`)
			.join(", ") || "none";
	const parts: string[] = [];
	if (pending.class !== undefined) parts.push(`class ${pending.class || "(none)"}`);
	if (pending.level !== undefined) parts.push(`level ${pending.level}`);
	if (pending.skills) parts.push(`skills: ${list(pending.skills)}`);
	if (pending.tools) parts.push(`tools: ${list(pending.tools)}`);
	return <span>{parts.join("; ")}.</span>;
}

function Bonuses(props: { of: Record<string, number>; nameOf: (id: string) => string; none: string }): ReactNode {
	const rows = Object.entries(props.of).sort((a, b) => props.nameOf(a[0]).localeCompare(props.nameOf(b[0])));
	if (rows.length === 0) return <p className="muted small">{props.none}</p>;
	return (
		<span className="chips">
			{rows.map(([id, n]) => (
				<span className="chip" key={id}>
					{props.nameOf(id)} <b>&nbsp;{showBonus(n)}</b>
				</span>
			))}
		</span>
	);
}

function ItemList(props: { items: Held[]; none: string; action?: string; onAction: (item: Held) => void }): ReactNode {
	if (props.items.length === 0) return <p className="muted small">{props.none}</p>;
	return (
		<ul className="item-list">
			{props.items.map((item) => (
				<li key={item.itemId}>
					<span className="qty">{item.qty}</span>
					<span className="grow">
						<b>{item.name}</b> <span className="chip quiet">{item.kind}</span>
						{item.description && <span className="muted small item-text">{item.description}</span>}
					</span>
					{props.action && (
						<button className="ghost small" onClick={() => props.onAction(item)}>
							{props.action}
						</button>
					)}
				</li>
			))}
		</ul>
	);
}

// ---------- a character's sheet ----------

function BonusPicker(props: { label: string; all: Array<{ id: string; name: string }>; value: Record<string, number>; onChange: (v: Record<string, number>) => void; hint: string }): ReactNode {
	const left = props.all.filter((x) => !(x.id in props.value));
	return (
		<Field label={props.label} hint={props.hint}>
			<div className="fx-list">
				{Object.entries(props.value).map(([id, n]) => (
					<div className="fx-row" key={id}>
						<span className="grow">{props.all.find((x) => x.id === id)?.name ?? id}</span>
						<input className="fx-num" type="number" min={-10} max={30} value={n} onChange={(e) => props.onChange({ ...props.value, [id]: Math.max(-10, Math.min(30, Number(e.target.value) || 0)) })} aria-label="Bonus" />
						<button
							className="ghost small"
							onClick={() => {
								const { [id]: _gone, ...rest } = props.value;
								props.onChange(rest);
							}}
							aria-label="Remove"
						>
							✕
						</button>
					</div>
				))}
				{left.length > 0 && (
					<select value="" onChange={(e) => e.target.value && props.onChange({ ...props.value, [e.target.value]: 0 })}>
						<option value="">Add…</option>
						{left.map((x) => (
							<option key={x.id} value={x.id}>
								{x.name}
							</option>
						))}
					</select>
				)}
			</div>
		</Field>
	);
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function CharacterForm(props: { rules: Ruleset; character?: CharacterView; onClose: () => void; onDone: () => Promise<void>; onGone?: () => void }): ReactNode {
	const { base, campaign, isDm, user } = useCampaign();
	const ch = props.character;
	const full = ch?.full;
	const action = useAction();
	const [name, setName] = useState(ch?.name ?? "");
	// A player sees what they have asked for, so that they can go on editing it; the DM sees what is in force.
	const asked = isDm ? null : full?.pending;
	const [was] = useState({ cls: asked?.class ?? ch?.class ?? "", level: asked?.level ?? ch?.level ?? 1, skills: asked?.skills ?? full?.sheet.skills ?? {}, tools: asked?.tools ?? full?.sheet.tools ?? {} });
	const [cls, setCls] = useState(was.cls);
	const [level, setLevel] = useState(was.level);
	const [skills, setSkills] = useState(was.skills);
	const [tools, setTools] = useState(was.tools);
	const [languages, setLanguages] = useState(full?.sheet.languages ?? "");
	const [notes, setNotes] = useState(full?.notes ?? "");
	const [owner, setOwner] = useState(user.id);
	const [picture, setPicture] = useState<File | null>(null);
	const [confirming, setConfirming] = useState(false);

	const save = (): Promise<boolean> =>
		action.run(async () => {
			let id = ch?.id;
			if (!id) id = (await api<{ id: string }>("POST", `${base}/characters`, { name, class: cls, level, ...(isDm && owner !== user.id ? { ownerId: owner } : {}) })).id;
			const body: Record<string, unknown> = {};
			if (ch && name !== ch.name) body.name = name;
			if (ch && cls !== was.cls) body.class = cls;
			if (ch && level !== was.level) body.level = level;
			if (!same(skills, was.skills)) body.skills = skills;
			if (!same(tools, was.tools)) body.tools = tools;
			if (languages !== (full?.sheet.languages ?? "")) body.languages = languages;
			if (notes !== (full?.notes ?? "")) body.notes = notes;
			if (picture) {
				const form = new FormData();
				form.set("file", picture);
				form.set("purpose", "portrait");
				body.portraitFileId = (await sendForm<{ id: string }>(`${base}/files`, form)).id;
			}
			if (Object.keys(body).length) await api("PATCH", `${base}/characters/${id}`, body);
			await props.onDone();
		});

	return (
		<Modal title={ch ? `Edit ${ch.name}` : "New character"} onClose={props.onClose} wide>
			{!isDm && <p className="note">Name, picture, languages and notes change at once. Class, level, skills and tools go to your DM to approve first.</p>}
			<div className="two">
				<Field label="Name">
					<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus />
				</Field>
				<Field label="Picture" hint="PNG, JPEG or WebP, up to 5 MB.">
					<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setPicture(e.target.files?.[0] ?? null)} />
				</Field>
				<Field label="Class">
					<input value={cls} onChange={(e) => setCls(e.target.value)} maxLength={60} placeholder="Ranger, Artificer…" />
				</Field>
				<Field label="Level">
					<input type="number" min={1} max={20} value={level} onChange={(e) => setLevel(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
				</Field>
			</div>
			{isDm && !ch && (
				<Field label="Played by">
					<select value={owner} onChange={(e) => setOwner(e.target.value)}>
						{campaign.members
							.filter((m) => m.role !== "spectator")
							.map((m) => (
								<option key={m.userId} value={m.userId}>
									{m.name}
								</option>
							))}
					</select>
				</Field>
			)}
			<div className="two">
				<BonusPicker label="Skills" all={props.rules.skills} value={skills} onChange={setSkills} hint="The total bonus you add to the d20 for each. Leave out the ones that are just +0." />
				<BonusPicker label="Tools" all={props.rules.tools} value={tools} onChange={setTools} hint="Tools the character can use, with the bonus when rolling with them." />
			</div>
			<Field label="Languages">
				<input value={languages} onChange={(e) => setLanguages(e.target.value)} maxLength={400} placeholder="Common, Dwarvish…" />
			</Field>
			<Field label="Notes" hint="Only you and the DM see these.">
				<textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={8000} />
			</Field>
			<ErrorLine error={action.error} />
			<div className="row">
				{ch &&
					(confirming ? (
						<>
							<span className="error small">Remove {ch.name} for good? What they carry goes to the stash.</span>
							<button className="danger small" disabled={action.busy} onClick={() => action.run(async () => (await api("DELETE", `${base}/characters/${ch.id}`), props.onGone?.()))}>
								Yes, remove
							</button>
						</>
					) : (
						<button className="ghost small" onClick={() => setConfirming(true)}>
							Remove this character…
						</button>
					))}
				<span className="spacer" />
				<button onClick={props.onClose}>Cancel</button>
				<button className="primary" disabled={action.busy || !name.trim()} onClick={save}>
					{ch ? "Save" : "Create"}
				</button>
			</div>
		</Modal>
	);
}

// ---------- handing things over ----------

function Amount(props: { item?: Held; gold: number; qty: number; setQty: (n: number) => void }): ReactNode {
	const max = props.item ? props.item.qty : props.gold;
	return (
		<Field label={props.item ? `How many (of ${max})` : `Gold pieces (of ${max})`}>
			<input type="number" min={1} max={max} value={props.qty} onChange={(e) => props.setQty(Math.max(1, Math.min(max, Number(e.target.value) || 1)))} />
		</Field>
	);
}

function GiveForm(props: { party: PartyView; from: CharacterView; item?: Held; onClose: () => void; onDone: () => Promise<void> }): ReactNode {
	const { base } = useCampaign();
	const action = useAction();
	const others = props.party.characters.filter((ch) => ch.id !== props.from.id);
	const [to, setTo] = useState("stash");
	const [qty, setQty] = useState(1);
	return (
		<Modal title={props.item ? `Give ${props.item.name}` : "Give gold"} onClose={props.onClose}>
			<Field label={`From ${props.from.name} to`}>
				<select value={to} onChange={(e) => setTo(e.target.value)}>
					<option value="stash">The party's stash</option>
					{others.map((ch) => (
						<option key={ch.id} value={ch.id}>
							{ch.name}
						</option>
					))}
				</select>
			</Field>
			<Amount item={props.item} gold={props.from.full?.gold ?? 0} qty={qty} setQty={setQty} />
			<ErrorLine error={action.error} />
			<div className="row">
				<span className="spacer" />
				<button onClick={props.onClose}>Cancel</button>
				<button className="primary" disabled={action.busy} onClick={() => action.run(async () => (await api("POST", `${base}/characters/${props.from.id}/give`, props.item ? { to, itemId: props.item.itemId, qty } : { to, gold: qty }), await props.onDone()))}>
					Give
				</button>
			</div>
		</Modal>
	);
}

function TakeForm(props: { party: PartyView; mine: CharacterView[]; item?: Held; onClose: () => void; onDone: () => Promise<void> }): ReactNode {
	const { base } = useCampaign();
	const action = useAction();
	const [who, setWho] = useState(props.mine[0]?.id ?? "");
	const [qty, setQty] = useState(1);
	return (
		<Modal title={props.item ? `Take ${props.item.name}` : "Take gold from the stash"} onClose={props.onClose}>
			<Field label="Who takes it?">
				<select value={who} onChange={(e) => setWho(e.target.value)}>
					{props.mine.map((ch) => (
						<option key={ch.id} value={ch.id}>
							{ch.name}
						</option>
					))}
				</select>
			</Field>
			<Amount item={props.item} gold={props.party.stash.gold} qty={qty} setQty={setQty} />
			<ErrorLine error={action.error} />
			<div className="row">
				<span className="spacer" />
				<button onClick={props.onClose}>Cancel</button>
				<button className="primary" disabled={action.busy || !who} onClick={() => action.run(async () => (await api("POST", `${base}/stash/take`, props.item ? { characterId: who, itemId: props.item.itemId, qty } : { characterId: who, gold: qty }), await props.onDone()))}>
					Take
				</button>
			</div>
		</Modal>
	);
}

function GrantForm(props: { character: CharacterView; refs: Refs; onClose: () => void; onDone: () => Promise<void> }): ReactNode {
	const { base } = useCampaign();
	const action = useAction();
	const [effects, setEffects] = useState<Effect[]>([{ type: "gold", amount: "10" }]);
	const [story, setStory] = useState("");
	return (
		<Modal title={`Give to, or take from, ${props.character.name}`} onClose={props.onClose} wide>
			<p className="muted small">Gold, days, items, lore, a recipe, a puzzle box. A minus takes away. It goes in their downtime record, where you can undo it.</p>
			<EffectsEditor value={effects} onChange={setEffects} refs={props.refs} add="Add something…" />
			<Field label="What they are told (optional)">
				<input value={story} onChange={(e) => setStory(e.target.value)} maxLength={1000} placeholder="A purse from the grateful mayor." />
			</Field>
			<ErrorLine error={action.error} />
			<div className="row">
				<span className="spacer" />
				<button onClick={props.onClose}>Cancel</button>
				<button className="primary" disabled={action.busy || effects.length === 0} onClick={() => action.run(async () => (await api("POST", `${base}/characters/${props.character.id}/grant`, { effects, story }), await props.onDone()))}>
					Do it
				</button>
			</div>
		</Modal>
	);
}

// ---------- time ----------

function TimeForm(props: { party: PartyView; onClose: () => void; onDone: () => Promise<void> }): ReactNode {
	const { base } = useCampaign();
	const action = useAction();
	const every = props.party.calendar.bastionEvery;
	const [days, setDays] = useState(every || 7);
	const [award, setAward] = useState(true);
	const [note, setNote] = useState("");
	const [onlyDays, setOnlyDays] = useState(1);
	const turns = every > 0 ? Math.floor((props.party.day + days) / every) - Math.floor(props.party.day / every) : 0;
	return (
		<Modal title="Time passes" onClose={props.onClose}>
			<p className="muted">It is {props.party.date}.</p>
			<Field label="How many days go by?">
				<input type="number" min={1} max={3650} value={days} onChange={(e) => setDays(Math.max(1, Math.min(3650, Number(e.target.value) || 1)))} />
			</Field>
			<label className="check">
				<input type="checkbox" checked={award} onChange={(e) => setAward(e.target.checked)} />
				<span>Every character gets those days as downtime to spend</span>
			</label>
			<Field label="A line for the timeline (optional)">
				<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="The party rests in town." />
			</Field>
			<p className="note">
				{turns > 0 ? `${turns} bastion turn${turns === 1 ? "" : "s"} will come round.` : every > 0 ? `No bastion turn falls in these days (one comes every ${every}).` : "Bastion turns are called by hand in this campaign."}
			</p>
			<ErrorLine error={action.error} />
			<div className="row">
				<span className="spacer" />
				<button onClick={props.onClose}>Cancel</button>
				<button className="primary" disabled={action.busy} onClick={() => action.run(async () => (await api("POST", `${base}/calendar/advance`, { days, award, note }), await props.onDone()))}>
					Move the calendar on
				</button>
			</div>
			<hr />
			<div className="row">
				<span className="grow small">Or hand out downtime days without moving the calendar (a minus takes them back):</span>
				<input className="fx-num" type="number" min={-365} max={365} value={onlyDays} onChange={(e) => setOnlyDays(Number(e.target.value) || 0)} aria-label="Days" />
				<button className="small" disabled={action.busy || onlyDays === 0} onClick={() => action.run(async () => (await api("POST", `${base}/characters/award`, { days: onlyDays }), await props.onDone()))}>
					Give to all
				</button>
			</div>
		</Modal>
	);
}

function CalendarForm(props: { calendar: Calendar; day: number; onClose: () => void; onDone: () => Promise<void> }): ReactNode {
	const { base } = useCampaign();
	const action = useAction();
	const cal = props.calendar;
	const [months, setMonths] = useState(cal.months.map((m) => `${m.name}: ${m.days}`).join("\n"));
	const [weekdays, setWeekdays] = useState(cal.weekdays.join(", "));
	const [seasons, setSeasons] = useState(cal.seasons.map((s) => `${s.name}: ${s.months.map((m) => m + 1).join(", ")}`).join("\n"));
	const [startYear, setStartYear] = useState(cal.startYear);
	const [era, setEra] = useState(cal.era);
	const [bastionEvery, setBastionEvery] = useState(cal.bastionEvery);
	const [day, setDay] = useState(props.day);

	const save = (): Promise<boolean> =>
		action.run(async () => {
			const lines = (text: string): string[][] =>
				text
					.split("\n")
					.map((l) => l.trim())
					.filter(Boolean)
					.map((l) => l.split(":").map((part) => part.trim()));
			const calendar: Calendar = {
				months: lines(months).map(([name, days]) => ({ name: name ?? "", days: Number(days) || 30 })),
				weekdays: weekdays
					.split(",")
					.map((d) => d.trim())
					.filter(Boolean),
				seasons: lines(seasons).map(([name, list]) => ({
					name: name ?? "",
					months: (list ?? "")
						.split(",")
						.map((n) => Number(n.trim()) - 1)
						.filter((n) => Number.isInteger(n) && n >= 0),
				})),
				startYear,
				era,
				bastionEvery,
			};
			await api("PUT", `${base}/calendar`, { calendar, day });
			await props.onDone();
		});

	return (
		<Modal title="The calendar" onClose={props.onClose} wide>
			<div className="two">
				<Field label="Months" hint="One to a line, as: name: days in it.">
					<textarea rows={8} value={months} onChange={(e) => setMonths(e.target.value)} />
				</Field>
				<div>
					<Field label="Days of the week" hint="With commas between. Leave empty to show dates without a weekday.">
						<input value={weekdays} onChange={(e) => setWeekdays(e.target.value)} />
					</Field>
					<Field label="Seasons" hint="One to a line, as: name: the numbers of its months.">
						<textarea rows={4} value={seasons} onChange={(e) => setSeasons(e.target.value)} />
					</Field>
				</div>
				<Field label="The year the campaign began in">
					<input type="number" value={startYear} onChange={(e) => setStartYear(Number(e.target.value) || 0)} />
				</Field>
				<Field label="Written after the year" hint='For example "of the Empire".'>
					<input value={era} onChange={(e) => setEra(e.target.value)} maxLength={40} />
				</Field>
				<Field label="A bastion turn comes round every" hint="In days, as the calendar moves on. 0: only when you call one on the Bastions page.">
					<input type="number" min={0} max={365} value={bastionEvery} onChange={(e) => setBastionEvery(Math.max(0, Number(e.target.value) || 0))} />
				</Field>
				<Field label="Days since the campaign began" hint="Change this to set today's date directly. Nothing else happens.">
					<input type="number" min={0} value={day} onChange={(e) => setDay(Math.max(0, Number(e.target.value) || 0))} />
				</Field>
			</div>
			<ErrorLine error={action.error} />
			<div className="row">
				<span className="spacer" />
				<button onClick={props.onClose}>Cancel</button>
				<button className="primary" disabled={action.busy} onClick={save}>
					Save
				</button>
			</div>
		</Modal>
	);
}

// ---------- items ----------

function ItemForm(props: { item?: ItemView; onClose: () => void; onDone: () => Promise<void> }): ReactNode {
	const { base } = useCampaign();
	const action = useAction();
	const it = props.item;
	const [name, setName] = useState(it?.name ?? "");
	const [kind, setKind] = useState(it?.kind ?? "Gear");
	const [description, setDescription] = useState(it?.description ?? "");
	const [dmNotes, setDmNotes] = useState(it?.dmNotes ?? "");
	const [value, setValue] = useState(it?.value ?? 0);
	const [confirming, setConfirming] = useState(false);
	const body = { name, kind, description, dmNotes, value };
	return (
		<Modal title={it ? `Edit ${it.name}` : "New item"} onClose={props.onClose}>
			<div className="two">
				<Field label="Name">
					<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
				</Field>
				<Field label="Kind">
					<select value={kind} onChange={(e) => setKind(e.target.value)}>
						{ITEM_KINDS.map((k) => (
							<option key={k}>{k}</option>
						))}
					</select>
				</Field>
			</div>
			<Field label="What players read about it">
				<textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} />
			</Field>
			<Field label="Your own notes" hint="Never shown to players.">
				<textarea rows={2} value={dmNotes} onChange={(e) => setDmNotes(e.target.value)} maxLength={4000} />
			</Field>
			<Field label="Worth, in gold pieces">
				<input type="number" min={0} value={value} onChange={(e) => setValue(Math.max(0, Number(e.target.value) || 0))} />
			</Field>
			<ErrorLine error={action.error} />
			<div className="row">
				{it &&
					(confirming ? (
						<>
							<span className="error small">Delete it everywhere, from every pack?</span>
							<button className="danger small" disabled={action.busy} onClick={() => action.run(async () => (await api("DELETE", `${base}/items/${it.id}`), await props.onDone()))}>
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
				<button className="primary" disabled={action.busy || !name.trim()} onClick={() => action.run(async () => (await api(it ? "PATCH" : "POST", it ? `${base}/items/${it.id}` : `${base}/items`, body), await props.onDone()))}>
					Save
				</button>
			</div>
		</Modal>
	);
}
