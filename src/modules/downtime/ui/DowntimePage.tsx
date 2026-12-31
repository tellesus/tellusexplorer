// Downtime: what the party can do with its days where it is now, what is being made,
// and the record of what came of it all.

import { type ReactNode, useState } from "react";
import { facilityName } from "../../../shared/effects.ts";
import { api, useLoad } from "../../../web/api.ts";
import { useRefs } from "../../../web/effects.tsx";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { Link } from "../../../web/router.tsx";
import { Empty, ErrorLine, Field, Modal, useAction, whenExact } from "../../../web/ui.tsx";
import { type CharacterView, type PartyView, bonusFor, showBonus } from "../../characters/rules.ts";
import { Portrait, useRuleset } from "../../characters/ui/PartyPage.tsx";
import { ACTIVITY_KINDS, type ActivityView, BAND_NAMES, type CheckRoll, type DowntimeView, type LogView, type ProjectView, type RecipeView } from "../rules.ts";
import { ActivityEditor, RecipeEditor } from "./Editors.tsx";

type Dialog = { type: "do"; activity: ActivityView } | { type: "activity"; activity?: ActivityView } | { type: "recipe"; recipe?: RecipeView } | { type: "work"; project: ProjectView };

export function DowntimePage(): ReactNode {
	const { base, path, campaign, isDm } = useCampaign();
	const down = useLoad<DowntimeView>(`${base}/downtime`, ["downtime.", "character.", "calendar.", "project.", "stash.", "faction.", "party."]);
	const party = useLoad<PartyView>(`${base}/party`, ["character.", "calendar.", "downtime.", "project.", "stash.", "puzzle.", "heat.", "member."]);
	const refs = useRefs(base, isDm);
	const rules = useRuleset();
	const action = useAction();
	const [who, setWho] = useState("");
	const [dialog, setDialog] = useState<Dialog | null>(null);
	const [result, setResult] = useState<LogView | null>(null);

	if (!down.data || !party.data) return down.loading || party.loading ? <p className="muted">Counting the days…</p> : <ErrorLine error={down.error?.message ?? party.error?.message ?? "Downtime could not be loaded."} />;
	const d = down.data;
	const canWrite = campaign.role !== "spectator";
	const mine = party.data.characters.filter((ch) => ch.full && (ch.mine || isDm));
	const actor = mine.find((ch) => ch.id === who) ?? mine[0];
	const nameOf = (id: string): string => rules.skills.find((s) => s.id === id)?.name ?? rules.tools.find((t) => t.id === id)?.name ?? id;
	const reload = async (): Promise<void> => {
		await Promise.all([down.reload(), party.reload()]);
		refs.reload();
	};
	const close = async (): Promise<void> => {
		setDialog(null);
		await reload();
	};
	const canMake = (r: RecipeView): string | null => {
		if (!actor?.full) return "Choose a character.";
		if (r.blocked) return r.blocked;
		if (r.tool && !(r.tool in actor.full.sheet.tools)) return `${actor.name} cannot use ${nameOf(r.tool).toLowerCase()}.`;
		return null;
	};
	const active = d.projects.filter((p) => p.status === "active");

	return (
		<div className="downtime">
			<div className="row wrap">
				<div className="grow">
					<h1>Downtime</h1>
					<p className="muted date-line">
						{d.date}
						{d.season && <span className="chip quiet">{d.season}</span>}
					</p>
				</div>
				{isDm && (
					<>
						<button onClick={() => setDialog({ type: "activity" })}>New activity</button>
						<button onClick={() => setDialog({ type: "recipe" })}>New recipe</button>
					</>
				)}
			</div>

			<section className="card where">
				<b>Where the party is:</b> {d.where.label}
				<span className="chips">
					{d.where.facilities.map((f) => (
						<span className="chip on" key={f}>
							{facilityName(f)}
						</span>
					))}
				</span>
				<p className="muted small">What can be done depends on the land the party stands on and what the places there offer. {isDm ? "Move the party on the map, and give places their facilities there." : ""}</p>
			</section>

			{mine.length === 0 ? (
				<Empty>
					{canWrite ? (
						<>
							Downtime is spent by characters. <Link to={`${path}/party`}>Add yours on the Party page</Link> first.
						</>
					) : (
						"Spectators can watch but have no days to spend."
					)}
				</Empty>
			) : (
				<div className="who-row">
					{mine.map((ch) => (
						<button key={ch.id} className={`who${actor?.id === ch.id ? " on" : ""}`} onClick={() => setWho(ch.id)}>
							<Portrait character={ch} />
							<span>
								<b>{ch.name}</b>
								<span className="muted small">
									{ch.full!.days} day{ch.full!.days === 1 ? "" : "s"} · {ch.full!.gold} GP
								</span>
							</span>
						</button>
					))}
				</div>
			)}
			<ErrorLine error={action.error} />

			<h2>What there is to do</h2>
			{d.activities.length === 0 && (
				<Empty>
					{isDm ? (
						<>
							Nothing yet. Write your own activities, or start from a set of foraging, asking around, research, wages and a few recipes that you can then change.
							<br />
							<button className="primary" disabled={action.busy} onClick={() => action.run(async () => (await api("POST", `${base}/downtime/starter`), await reload()))}>
								Add the starter set
							</button>
						</>
					) : (
						"Your DM has not set up any downtime activities yet."
					)}
				</Empty>
			)}
			<div className="act-grid">
				{d.activities.map((a) => {
					const kind = ACTIVITY_KINDS.find((k) => k.id === a.kind);
					return (
						<div key={a.id} className={`act${a.blocked ? " off" : ""}${a.enabled ? "" : " hidden-act"}`}>
							<div className="row">
								<span className="act-glyph" aria-hidden>
									{kind?.glyph ?? "★"}
								</span>
								<h3 className="grow">{a.name}</h3>
								{isDm && (
									<button className="ghost small" onClick={() => setDialog({ type: "activity", activity: a })}>
										Edit
									</button>
								)}
							</div>
							<p className="act-text">{a.summary}</p>
							<span className="chips">
								<Cost days={a.cost.days} gold={a.cost.gold} items={a.cost.items} />
								{a.needs && <span className="chip quiet" title="The character doing this needs that standing">Needs: {a.needs}</span>}
								{a.dmCall && <span className="chip secret">The DM decides</span>}
								{!a.enabled && <span className="chip quiet">Switched off</span>}
							</span>
							{a.blocked && <p className="blocked small">{a.blocked}</p>}
							{canWrite && actor && (
								<button className={a.blocked ? "small" : "primary small"} disabled={!!a.blocked && !isDm} onClick={() => setDialog({ type: "do", activity: a })}>
									{a.blocked && isDm ? "Do it anyway…" : "Do this…"}
								</button>
							)}
						</div>
					);
				})}
			</div>

			{(d.recipes.length > 0 || active.length > 0 || isDm) && (
				<>
					<h2>Making things</h2>
					{active.map((p) => (
						<div className="card project" key={p.id}>
							<div className="row">
								<span className="grow">
									<b>{p.name}</b> <span className="muted small">begun by {p.characterName}</span>
								</span>
								<span className="small">
									{p.daysDone} of {p.daysNeeded} days
								</span>
								{canWrite && actor && (
									<button className="primary small" disabled={!!p.blocked && !isDm} onClick={() => setDialog({ type: "work", project: p })}>
										Work on it…
									</button>
								)}
							</div>
							<div className="bar-back">
								<div className="bar-fill" style={{ width: `${Math.round((100 * p.daysDone) / Math.max(1, p.daysNeeded))}%` }} />
							</div>
							{p.blocked && <p className="blocked small">{p.blocked}</p>}
						</div>
					))}
					{d.recipes.length === 0 && <p className="muted small">The party knows no recipes yet.</p>}
					<div className="act-grid">
						{d.recipes.map((r) => {
							const why = canMake(r);
							return (
								<div key={r.id} className={`act${why ? " off" : ""}${r.known ? "" : " hidden-act"}`}>
									<div className="row">
										<span className="act-glyph" aria-hidden>
											⚒
										</span>
										<h3 className="grow">{r.name}</h3>
										{isDm && (
											<button className="ghost small" onClick={() => setDialog({ type: "recipe", recipe: r })}>
												Edit
											</button>
										)}
									</div>
									<p className="act-text">
										Makes {r.makes.qty} × {r.makes.name}.{r.note ? ` ${r.note}` : ""}
									</p>
									<span className="chips">
										<Cost days={r.days} gold={r.gold} items={r.ingredients} />
										{r.tool && <span className="chip">{nameOf(r.tool)}</span>}
										{r.facility && <span className="chip">{facilityName(r.facility)}</span>}
										{!r.known && <span className="chip quiet">The party does not know it</span>}
									</span>
									{why && actor && <p className="blocked small">{why}</p>}
									{canWrite && actor && (
										<button className="small" disabled={action.busy || (!!why && !isDm)} onClick={() => action.run(async () => (await api("POST", `${base}/projects`, { characterId: actor.id, recipeId: r.id }), await reload()))} title="Takes the ingredients and the gold now; the days are put in afterwards, by anyone able.">
											Begin
										</button>
									)}
								</div>
							);
						})}
					</div>
				</>
			)}

			<h2>{isDm ? "What everyone has done" : "What you have done"}</h2>
			{d.log.length === 0 && <p className="muted small">Nothing yet.</p>}
			<div className="log">
				{d.log.map((l) => (
					<LogEntry key={l.id} log={l} nameOf={nameOf} onChanged={reload} />
				))}
			</div>

			{dialog?.type === "do" && actor && (
				<DoForm
					activity={dialog.activity}
					actor={actor}
					entries={d.entries}
					nameOf={nameOf}
					all={[...rules.skills, ...rules.tools]}
					onClose={() => setDialog(null)}
					onDone={async (log) => {
						setDialog(null);
						setResult(log);
						await reload();
					}}
				/>
			)}
			{dialog?.type === "work" && actor && <WorkForm project={dialog.project} actor={actor} onClose={() => setDialog(null)} onDone={close} />}
			{dialog?.type === "activity" && <ActivityEditor activity={dialog.activity} refs={refs} rules={rules} onClose={() => setDialog(null)} onDone={close} />}
			{dialog?.type === "recipe" && <RecipeEditor recipe={dialog.recipe} refs={refs} rules={rules} onClose={() => setDialog(null)} onDone={close} />}
			{result && (
				<Modal title={result.title} onClose={() => setResult(null)}>
					<LogBody log={result} nameOf={nameOf} big />
					<div className="row">
						<span className="spacer" />
						<button className="primary" onClick={() => setResult(null)}>
							Done
						</button>
					</div>
				</Modal>
			)}
		</div>
	);
}

function Cost(props: { days: number; gold: number; items: Array<{ name: string; qty: number }> }): ReactNode {
	return (
		<>
			{props.days > 0 && (
				<span className="chip">
					{props.days} day{props.days === 1 ? "" : "s"}
				</span>
			)}
			{props.gold > 0 && <span className="chip">{props.gold} GP</span>}
			{props.items.map((i, n) => (
				<span className="chip" key={n}>
					{i.qty} × {i.name}
				</span>
			))}
		</>
	);
}

// ---------- doing something ----------

function DoForm(props: { activity: ActivityView; actor: CharacterView; entries: Array<{ id: string; title: string }>; nameOf: (id: string) => string; all: Array<{ id: string; name: string }>; onClose: () => void; onDone: (log: LogView) => Promise<void> }): ReactNode {
	const { base } = useCampaign();
	const a = props.activity;
	const sheet = props.actor.full!.sheet;
	const action = useAction();
	// Offer what the activity allows, best bonus first; with nothing named, anything the character has written down.
	const options = (a.options.length ? a.options : [...new Set([...Object.keys(sheet.skills), ...Object.keys(sheet.tools), ...props.all.map((x) => x.id)])]).map((id) => ({ id, bonus: bonusFor(sheet, id) }));
	const best = [...options].sort((x, y) => y.bonus - x.bonus)[0];
	const [withId, setWithId] = useState(best?.id ?? "");
	const [times, setTimes] = useState(1);
	const [intent, setIntent] = useState("");
	const [entryId, setEntryId] = useState(props.entries[0]?.id ?? "");
	const days = a.cost.days * times;
	const gold = a.cost.gold * times;
	const short = days > props.actor.full!.days ? `${props.actor.name} has only ${props.actor.full!.days} downtime day${props.actor.full!.days === 1 ? "" : "s"}.` : gold > props.actor.full!.gold ? `${props.actor.name} has only ${props.actor.full!.gold} GP.` : null;

	const go = (): Promise<boolean> =>
		action.run(async () => {
			const log = await api<LogView>("POST", `${base}/downtime/do`, { characterId: props.actor.id, activityId: a.id, times, ...(a.rolls && withId ? { with: withId } : {}), intent, ...(a.kind === "research" ? { entryId } : {}) });
			await props.onDone(log);
		});

	return (
		<Modal title={`${props.actor.name}: ${a.name}`} onClose={props.onClose}>
			<p>{a.summary}</p>
			{a.kind === "research" && (
				<Field label="What are you looking into?" hint="Something the party already knows a little about.">
					{props.entries.length ? (
						<select value={entryId} onChange={(e) => setEntryId(e.target.value)}>
							{props.entries.map((en) => (
								<option key={en.id} value={en.id}>
									{en.title}
								</option>
							))}
						</select>
					) : (
						<span className="muted">The party's library is empty, so there is nothing to follow up yet.</span>
					)}
				</Field>
			)}
			{a.rolls && (
				<Field label="Roll with" hint="A d20 plus this bonus, rolled for you.">
					<select value={withId} onChange={(e) => setWithId(e.target.value)}>
						{options.map((o) => (
							<option key={o.id} value={o.id}>
								{props.nameOf(o.id)} ({showBonus(o.bonus)})
							</option>
						))}
					</select>
				</Field>
			)}
			{a.repeat && (
				<Field label="How many times?" hint="Each go costs its days and is rolled on its own.">
					<input type="number" min={1} max={30} value={times} onChange={(e) => setTimes(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} />
				</Field>
			)}
			{a.dmCall && (
				<Field label="What are you trying to do?" hint="Your DM reads this, sees the roll and decides what comes of it.">
					<textarea rows={3} value={intent} onChange={(e) => setIntent(e.target.value)} maxLength={600} autoFocus />
				</Field>
			)}
			<p className="chips">
				<span className="muted small">This will cost</span>
				<Cost days={days} gold={gold} items={a.cost.items.map((i) => ({ name: i.name, qty: i.qty * times }))} />
				{days === 0 && gold === 0 && a.cost.items.length === 0 && <span className="chip">nothing</span>}
			</p>
			{short && <p className="blocked small">{short}</p>}
			<ErrorLine error={action.error} />
			<div className="row">
				<span className="spacer" />
				<button onClick={props.onClose}>Cancel</button>
				<button className="primary" disabled={action.busy || !!short || (a.kind === "research" && !entryId)} onClick={go}>
					{a.rolls ? "Roll" : "Go"}
				</button>
			</div>
		</Modal>
	);
}

function WorkForm(props: { project: ProjectView; actor: CharacterView; onClose: () => void; onDone: () => Promise<void> }): ReactNode {
	const { base, isDm } = useCampaign();
	const action = useAction();
	const p = props.project;
	const left = p.daysNeeded - p.daysDone;
	const have = props.actor.full!.days;
	const [days, setDays] = useState(Math.max(1, Math.min(left, have)));
	const [confirming, setConfirming] = useState(false);
	return (
		<Modal title={p.name} onClose={props.onClose}>
			<p>
				{left} day{left === 1 ? "" : "s"} of work left. {props.actor.name} has {have} to spend.
			</p>
			<Field label={`Days ${props.actor.name} puts in`}>
				<input type="number" min={1} max={Math.max(1, Math.min(left, have))} value={days} onChange={(e) => setDays(Math.max(1, Math.min(left, Number(e.target.value) || 1)))} />
			</Field>
			<ErrorLine error={action.error} />
			<div className="row">
				{(isDm || props.actor.id === p.characterId) &&
					(confirming ? (
						<>
							<span className="error small">Give it up? What went into it is lost.</span>
							<button className="danger small" disabled={action.busy} onClick={() => action.run(async () => (await api("DELETE", `${base}/projects/${p.id}`), await props.onDone()))}>
								Yes
							</button>
						</>
					) : (
						<button className="ghost small" onClick={() => setConfirming(true)}>
							Abandon…
						</button>
					))}
				<span className="spacer" />
				<button onClick={props.onClose}>Cancel</button>
				<button className="primary" disabled={action.busy || have < 1} onClick={() => action.run(async () => (await api("POST", `${base}/projects/${p.id}/work`, { characterId: props.actor.id, days }), await props.onDone()))}>
					Work
				</button>
			</div>
		</Modal>
	);
}

// ---------- the record ----------

export function Die(props: { roll: CheckRoll; nameOf: (id: string) => string }): ReactNode {
	const r = props.roll;
	return (
		<span className={`die-line ${r.band}`}>
			<span className="die" title="The d20">
				{r.die}
			</span>
			<span>
				{showBonus(r.bonus)} {r.with ? props.nameOf(r.with) : ""} = <b>{r.total}</b>
			</span>
			<span className="chip">{BAND_NAMES[r.band]}</span>
		</span>
	);
}

export function LogBody(props: { log: LogView; nameOf: (id: string) => string; big?: boolean }): ReactNode {
	const { detail } = props.log;
	const goes = Math.max(detail.rolls?.length ?? 0, detail.stories?.length ?? 0);
	return (
		<div className={props.big ? "log-body big" : "log-body"}>
			{detail.target && <p className="muted small">Looking into: {detail.target.title}</p>}
			{props.log.intent && <p className="intent">“{props.log.intent}”</p>}
			{Array.from({ length: goes }, (_, i) => (
				<div className="go" key={i}>
					{detail.rolls?.[i] && <Die roll={detail.rolls[i]!} nameOf={props.nameOf} />}
					{detail.stories?.[i] && <p>{detail.stories[i]}</p>}
				</div>
			))}
			{detail.story && <p className="story">{detail.story}</p>}
			{detail.lines && detail.lines.length > 0 && (
				<span className="chips">
					{detail.lines.map((line, i) => (
						<span className="chip on" key={i}>
							{line}
						</span>
					))}
				</span>
			)}
			{props.log.status === "waiting" && <p className="note">Waiting for the DM to say what comes of it.</p>}
			{props.log.status === "refused" && <p className="muted small">The DM turned this down. The days and gold came back.</p>}
			{props.log.status === "undone" && <p className="muted small">Undone by the DM.</p>}
		</div>
	);
}

/** One line of the record. For the DM it carries the ruling buttons and the undo. */
export function LogEntry(props: { log: LogView; nameOf: (id: string) => string; onChanged: () => Promise<void> }): ReactNode {
	const { base, isDm } = useCampaign();
	const action = useAction();
	const l = props.log;
	const [story, setStory] = useState("");
	const rule = (outcomeId: string | null): Promise<boolean> => action.run(async () => (await api("POST", `${base}/downtime/log/${l.id}/rule`, { outcomeId, story }), await props.onChanged()));
	return (
		<div className={`log-entry ${l.status}`}>
			<div className="row">
				<span className="grow">
					<b>{l.title}</b> <span className="muted small">{l.characterName} · {whenExact(l.createdAt)}</span>
				</span>
				{isDm && l.status === "done" && (
					<button className="ghost small" disabled={action.busy} onClick={() => action.run(async () => (await api("POST", `${base}/downtime/log/${l.id}/undo`), await props.onChanged()))} title="Puts back everything this cost and gave">
						Undo
					</button>
				)}
			</div>
			<LogBody log={l} nameOf={props.nameOf} />
			{isDm && l.status === "waiting" && (
				<div className="ruling">
					<input value={story} onChange={(e) => setStory(e.target.value)} maxLength={1000} placeholder="What you tell them (optional)" />
					<div className="row wrap">
						{(l.detail.choices ?? []).map((ch) => (
							<button key={ch.id} className="primary small" disabled={action.busy} onClick={() => rule(ch.id)}>
								{ch.label}
							</button>
						))}
						<button className="small" disabled={action.busy} onClick={() => rule(null)} title="Nothing happens, and the days and gold come back">
							Turn it down
						</button>
					</div>
				</div>
			)}
			<ErrorLine error={action.error} />
		</div>
	);
}
