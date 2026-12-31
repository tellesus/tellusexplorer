// Puzzle boxes: the list of them, and one box open on the table.

import { type ReactNode, useEffect, useState } from "react";
import { ApiError, api, useLoad } from "../../../web/api.ts";
import { ItemSelect, useRefs } from "../../../web/effects.tsx";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { Link, navigate } from "../../../web/router.tsx";
import { Empty, ErrorLine, Field, Modal, Prose, useAction } from "../../../web/ui.tsx";
import type { CharacterView, PartyView } from "../../characters/rules.ts";
import { type BoxCard, type BoxView, KIND_NAMES, type PuzzlesView, type RequirementView } from "../rules.ts";
import { BoxEditor } from "./BoxEditor.tsx";
import { KindPlayer } from "./kinds.tsx";

export function PuzzlesPage(props: { boxId?: string }): ReactNode {
	return props.boxId ? <BoxPage boxId={props.boxId} key={props.boxId} /> : <BoxList />;
}

function Progress(props: { box: BoxCard }): ReactNode {
	return (
		<span className="pz-dots" title={`${props.box.opened} of ${props.box.layers} layers open`}>
			{Array.from({ length: props.box.layers }, (_, i) => (
				<span key={i} className={i < props.box.opened ? "dot open" : i === props.box.opened ? "dot now" : "dot"} />
			))}
		</span>
	);
}

function BoxList(): ReactNode {
	const { base, path, isDm, campaign } = useCampaign();
	const list = useLoad<PuzzlesView>(`${base}/puzzles`, ["puzzle."]);
	const party = useLoad<PartyView>(`${base}/party`);
	const refs = useRefs(base, isDm);
	const action = useAction();
	const [dialog, setDialog] = useState<"new" | "quick" | null>(null);

	if (!list.data) return list.loading ? <p className="muted">Fetching the boxes…</p> : <ErrorLine error={list.error?.message ?? "The puzzle boxes could not be loaded."} />;
	const mine = (party.data?.characters ?? []).filter((ch) => ch.full && (ch.mine || isDm));
	const lend = (box: BoxCard): Promise<boolean> =>
		action.run(async () => {
			const helper = mine.find((ch) => ch.id !== box.holderId);
			if (!helper) throw new Error("You need a character of your own to lend a hand.");
			await api("POST", `${base}/puzzles/${box.id}/hand`, { characterId: helper.id });
			await list.reload();
		});

	return (
		<div className="puzzles">
			<div className="row wrap">
				<div className="grow">
					<h1>Puzzle boxes</h1>
					<p className="muted">Locked things the party has come by. Whoever holds a box can work on it; one in the stash is anybody's.</p>
				</div>
				{isDm && (
					<>
						<button onClick={() => setDialog("quick")}>Quick box…</button>
						<button className="primary" onClick={() => setDialog("new")}>
							Build a box
						</button>
					</>
				)}
			</div>
			<ErrorLine error={action.error} />
			{list.data.boxes.length === 0 && <Empty>{isDm ? "No boxes yet. A quick box is one generated lock, ready in two clicks; building one lets you stack layers, keys and rewards." : "The party holds no puzzle boxes yet."}</Empty>}
			<div className="act-grid">
				{list.data.boxes.map((box) => (
					<div key={box.id} className={`act pz-card${box.solved ? " solved" : ""}`}>
						<div className="row">
							<span className="act-glyph" aria-hidden>
								{box.solved ? "◇" : "◆"}
							</span>
							<h3 className="grow">{box.name}</h3>
							<Progress box={box} />
						</div>
						{box.description && <p className="act-text">{box.description}</p>}
						<span className="chips">
							<span className={box.holderId ? "chip" : "chip quiet"}>{box.holderName}</span>
							{box.solved && <span className="chip live">Open</span>}
						</span>
						<div className="row">
							{(box.canPlay || isDm) && (
								<Link to={`${path}/puzzles/${box.id}`} className={`button small${box.solved ? "" : " primary"}`}>
									{box.solved ? "Look inside" : isDm ? "Open" : "Work on it"}
								</Link>
							)}
							{box.wantsHand && campaign.role !== "spectator" && (
								<button className="small" disabled={action.busy} onClick={() => lend(box)} title="This box needs a second character before it will go any further">
									Lend a hand
								</button>
							)}
						</div>
					</div>
				))}
			</div>
			{dialog === "new" && <BoxEditor refs={refs} day={party.data?.day ?? 0} onClose={() => setDialog(null)} onDone={(id) => navigate(`${path}/puzzles/${id}`)} />}
			{dialog === "quick" && <QuickBox characters={list.data.characters ?? []} items={refs.items} onClose={() => setDialog(null)} onDone={(id) => navigate(`${path}/puzzles/${id}`)} />}
		</div>
	);
}

function QuickBox(props: { characters: Array<{ id: string; name: string }>; items: Array<{ id: string; name: string }>; onClose: () => void; onDone: (id: string) => void }): ReactNode {
	const { base } = useCampaign();
	const action = useAction();
	const [kind, setKind] = useState("");
	const [level, setLevel] = useState(1);
	const [to, setTo] = useState("stash");
	const [name, setName] = useState("");
	const [gold, setGold] = useState(0);
	const [itemId, setItemId] = useState("");
	return (
		<Modal title="A quick puzzle box" onClose={props.onClose}>
			<p className="muted small">One lock, made for you and always solvable. Hints cost a downtime day; a lock that takes guesses seizes for ten minutes after a run of wrong ones. You can edit it afterwards.</p>
			<div className="two">
				<Field label="Kind of lock">
					<select value={kind} onChange={(e) => setKind(e.target.value)}>
						<option value="">Surprise me</option>
						{KIND_NAMES.map((k) => (
							<option key={k.id} value={k.id}>
								{k.name}
							</option>
						))}
					</select>
				</Field>
				<Field label="How hard">
					<select value={level} onChange={(e) => setLevel(Number(e.target.value))}>
						<option value={1}>Easy</option>
						<option value={2}>Middling</option>
						<option value={3}>Hard</option>
					</select>
				</Field>
				<Field label="Who gets it">
					<select value={to} onChange={(e) => setTo(e.target.value)}>
						<option value="stash">The party's stash</option>
						{props.characters.map((ch) => (
							<option key={ch.id} value={ch.id}>
								{ch.name}
							</option>
						))}
						<option value="">Nobody yet</option>
					</select>
				</Field>
				<Field label="Its name (optional)">
					<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Made up if left empty" />
				</Field>
				<Field label="Gold inside">
					<input type="number" min={0} value={gold} onChange={(e) => setGold(Math.max(0, Number(e.target.value) || 0))} />
				</Field>
				<Field label="An item inside">
					<ItemSelect items={props.items} value={itemId} onChange={setItemId} none="None" />
				</Field>
			</div>
			<ErrorLine error={action.error} />
			<div className="row">
				<span className="spacer" />
				<button onClick={props.onClose}>Cancel</button>
				<button className="primary" disabled={action.busy} onClick={() => action.run(async () => props.onDone((await api<{ id: string }>("POST", `${base}/puzzles/generate`, { kind, level, to: to || null, name, gold, itemId })).id))}>
					Make it
				</button>
			</div>
		</Modal>
	);
}

// ---------- one box ----------

function clock(ms: number): string {
	const s = Math.ceil(ms / 1000);
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function BoxPage(props: { boxId: string }): ReactNode {
	const { base, path, isDm, campaign } = useCampaign();
	const url = `${base}/puzzles/${props.boxId}`;
	const loaded = useLoad<BoxView>(url, ["puzzle."]);
	const party = useLoad<PartyView>(`${base}/party`);
	const refs = useRefs(base, isDm);
	const action = useAction();
	const [fresh, setFresh] = useState<BoxView | null>(null);
	const [say, setSay] = useState("");
	const [who, setWho] = useState("");
	const [editing, setEditing] = useState(false);
	const [answers, setAnswers] = useState(false);
	const [seizedAt, setSeizedAt] = useState(0);
	const [, tick] = useState(0);

	// The newest copy wins: the one a move returned, until the page loads another.
	useEffect(() => setFresh(null), [loaded.data]);
	const box = fresh ?? loaded.data;
	const jammedFor = box?.current?.jammedFor ?? 0;
	useEffect(() => {
		if (jammedFor <= 0) return;
		setSeizedAt(Date.now());
		const t = setInterval(() => tick((n) => n + 1), 1000);
		return () => clearInterval(t);
	}, [jammedFor, box?.version]);

	if (!box) return loaded.loading ? <p className="muted">Turning it over…</p> : <ErrorLine error={loaded.error?.message ?? "No such puzzle box."} />;
	const canWrite = campaign.role !== "spectator";
	const mine = (party.data?.characters ?? []).filter((ch) => ch.full && (ch.mine || isDm));
	const inStash = box.holderId === "stash";
	const holder = (party.data?.characters ?? []).find((ch) => ch.id === box.holderId);
	/** Whose days and pack are used: the holder, or for a box in the stash whoever the player says. */
	const actor: CharacterView | undefined = inStash ? (mine.find((ch) => ch.id === who) ?? mine[0]) : holder?.full ? holder : undefined;
	const characterId = inStash ? actor?.id : undefined;
	const left = Math.max(0, jammedFor - (Date.now() - seizedAt));
	const live = box.canPlay && canWrite && left <= 0;
	const cur = box.current;

	/** Sends something to the box and shows what comes back. A copy gone stale is reloaded. */
	const send = (what: string, body: Record<string, unknown>): Promise<boolean> =>
		action.run(async () => {
			try {
				const res = await api<{ say?: string; hint?: string; box?: BoxView; gave?: string[] }>("POST", `${url}/${what}`, { version: box.version, characterId, ...body });
				setSay(res.say ?? "");
				if (res.box) setFresh(res.box);
				else await loaded.reload();
				if (res.gave?.length || what === "fit" || what === "hint") void party.reload();
			} catch (e) {
				if (e instanceof ApiError && e.status === 409) await loaded.reload();
				throw e;
			}
		});
	const give = (to: string | null): Promise<boolean> => action.run(async () => (await api("POST", `${url}/give`, { to }), await loaded.reload()));

	return (
		<div className="puzzle-box">
			<p>
				<Link to={`${path}/puzzles`}>← All puzzle boxes</Link>
			</p>
			<div className="row wrap">
				<div className="grow">
					<h1>{box.name}</h1>
					{box.description && <p className="muted">{box.description}</p>}
				</div>
				<Progress box={box} />
			</div>
			<div className="row wrap pz-holder">
				<span className={box.holderId ? "chip" : "chip quiet"}>{box.holderId ? `Held by: ${box.holderName}` : "Not handed out"}</span>
				{inStash && box.canPlay && mine.length > 1 && (
					<label className="row small">
						Working on it:
						<select className="fx-short" value={actor?.id ?? ""} onChange={(e) => setWho(e.target.value)}>
							{mine.map((ch) => (
								<option key={ch.id} value={ch.id}>
									{ch.name}
								</option>
							))}
						</select>
					</label>
				)}
				<span className="spacer" />
				{canWrite && (box.canPlay || isDm) && party.data && (
					<select className="fx-short" value="" onChange={(e) => e.target.value && give(e.target.value === "none" ? null : e.target.value)} aria-label="Hand it to">
						<option value="">Hand it to…</option>
						{!inStash && <option value="stash">The party's stash</option>}
						{party.data.characters
							.filter((ch) => ch.id !== box.holderId && (isDm || !inStash || ch.mine))
							.map((ch) => (
								<option key={ch.id} value={ch.id}>
									{ch.name}
								</option>
							))}
						{isDm && box.holderId && <option value="none">Nobody (take it out of play)</option>}
					</select>
				)}
				{isDm && <button onClick={() => setEditing(true)}>Edit</button>}
			</div>

			{box.past.map((layer, i) => (
				<div className="card pz-past" key={i}>
					<b>
						<span aria-hidden>◇ </span>
						{layer.title || `Layer ${i + 1}`}: open
					</b>
					{layer.rewardText && <Prose text={layer.rewardText} />}
					{layer.gave.length > 0 && (
						<span className="chips">
							{layer.gave.map((line, n) => (
								<span className="chip on" key={n}>
									{line}
								</span>
							))}
						</span>
					)}
				</div>
			))}

			{box.solved && (
				<section className="card pz-open">
					<h2>The box is open</h2>
					{box.inside ? <Prose text={box.inside} /> : <p className="muted">There is nothing more inside.</p>}
				</section>
			)}

			{!box.solved && !cur && !isDm && <Empty>{box.holderName} has this box. Only whoever holds it can work on it.</Empty>}

			{cur && (
				<section className="card pz-layer">
					<div className="row">
						<h2 className="grow">{cur.title || (box.layers > 1 ? `Layer ${box.opened + 1} of ${box.layers}` : "The lock")}</h2>
						<span className="chip quiet">{cur.kindName}</span>
					</div>
					{cur.intro && <Prose text={cur.intro} />}

					{cur.requirements.length > 0 && (
						<ul className="pz-needs">
							{cur.requirements.map((need, i) => (
								<Need key={i} need={need} index={i} locked={cur.locked} actor={actor} busy={action.busy} canAct={box.canPlay && canWrite} onSend={send} />
							))}
						</ul>
					)}

					{cur.locked ? (
						<p className="blocked">This layer is held shut until everything above is met.</p>
					) : (
						<>
							{left > 0 && <p className="pz-jam">The mechanism has seized. It should loosen in {clock(left)}.</p>}
							<KindPlayer kind={cur.kind} view={cur.view} busy={action.busy} live={live} onMove={(move) => void send("move", { move })} />
							{cur.triesLeft !== null && left <= 0 && (
								<p className="muted small">
									{cur.triesLeft} wrong {cur.triesLeft === 1 ? "try" : "tries"} left before it seizes.
								</p>
							)}
						</>
					)}
					{say && <p className="pz-say">{say}</p>}
					<ErrorLine error={action.error} />

					<div className="pz-hints">
						{cur.hints.map((hint, i) => (
							<p key={i} className="pz-hint">
								<span aria-hidden>✦ </span>
								{hint}
							</p>
						))}
						{box.canPlay && canWrite && (
							<div className="row wrap">
								<button className="small" disabled={action.busy || (!actor && !isDm)} onClick={() => send("hint", {})} title="Spend downtime studying the box">
									Study it for a hint{cur.hintDays > 0 ? ` (${cur.hintDays} downtime day${cur.hintDays === 1 ? "" : "s"})` : ""}
								</button>
								{actor?.full && cur.hintDays > 0 && (
									<span className="muted small">
										{actor.name} has {actor.full.days}.
									</span>
								)}
								{isDm && (
									<button className="small" disabled={action.busy} onClick={() => send("hint", { free: true })}>
										Give a hint for nothing
									</button>
								)}
							</div>
						)}
					</div>
				</section>
			)}

			{isDm && box.dm && (
				<section className="card dm-only">
					<div className="row wrap">
						<h3 className="grow">For the DM</h3>
						{cur && (
							<>
								<button className="small" disabled={action.busy} onClick={() => action.run(async () => (await api("POST", `${url}/nudge`, { action: "open" }), setSay(""), await loaded.reload(), void party.reload()))} title="Opens the layer being worked on and gives its reward">
									Open this layer
								</button>
								<button className="small" disabled={action.busy} onClick={() => action.run(async () => (await api("POST", `${url}/nudge`, { action: "unjam" }), await loaded.reload()))}>
									Free a seized lock
								</button>
								<button className="small" disabled={action.busy} onClick={() => action.run(async () => (await api("POST", `${url}/nudge`, { action: "reset" }), setSay(""), await loaded.reload()))} title="Puts this layer back as it began; what was fitted into it must be fitted again">
									Set this layer back
								</button>
							</>
						)}
						<button className="small" onClick={() => setAnswers(!answers)}>
							{answers ? "Hide the answers" : "Show the answers"}
						</button>
					</div>
					{answers && (
						<ol className="pz-answers">
							{box.dm.answers.map((a, i) => (
								<li key={i}>
									<b>{box.dm!.def.layers[i]?.title || KIND_NAMES.find((k) => k.id === box.dm!.def.layers[i]?.kind)?.name}:</b> {a}
								</li>
							))}
						</ol>
					)}
					{box.dm.dmNotes && <p className="pre">{box.dm.dmNotes}</p>}
				</section>
			)}

			{editing && box.dm && (
				<BoxEditor
					box={box}
					refs={refs}
					day={party.data?.day ?? 0}
					onClose={() => setEditing(false)}
					onDone={async () => {
						setEditing(false);
						setSay("");
						await loaded.reload();
					}}
					onGone={() => navigate(`${path}/puzzles`)}
				/>
			)}
		</div>
	);
}

function Need(props: { need: RequirementView; index: number; locked: boolean; actor?: CharacterView; busy: boolean; canAct: boolean; onSend: (what: string, body: Record<string, unknown>) => Promise<boolean> }): ReactNode {
	const { isDm } = useCampaign();
	const { need, index } = props;
	const [itemId, setItemId] = useState("");
	const [word, setWord] = useState("");
	const pack = props.actor?.full?.items ?? [];
	return (
		<li className={need.met ? "met" : ""}>
			<span className="need-mark" aria-hidden>
				{need.met ? "◇" : "◆"}
			</span>
			<span className="grow">
				{need.clue}
				{need.met && <span className="muted small"> Done.</span>}
				{!need.met && props.canAct && need.type === "item" && (
					<span className="row">
						<ItemSelect items={pack.map((i) => ({ id: i.itemId, name: `${i.name} (${i.qty})` }))} value={itemId} onChange={setItemId} none={pack.length ? "Choose something from the pack…" : "The pack is empty"} />
						<button className="small" disabled={props.busy || !itemId} onClick={() => props.onSend("fit", { index, itemId })}>
							Try it
						</button>
					</span>
				)}
				{!need.met && props.canAct && need.type === "word" && (
					<span className="row">
						<input value={word} onChange={(e) => setWord(e.target.value)} maxLength={100} placeholder="Say a word" aria-label="Say a word" />
						<button className="small" disabled={props.busy || !word.trim()} onClick={() => props.onSend("fit", { index, word })}>
							Say it
						</button>
					</span>
				)}
				{!need.met && need.type === "partner" && <span className="muted small"> Another character can lend a hand from the list of boxes.</span>}
			</span>
			{isDm && !need.met && (
				<button className="ghost small" disabled={props.busy} onClick={() => props.onSend("fit", { index, force: true })} title="Count this as met, whatever the box thinks">
					Count as met
				</button>
			)}
		</li>
	);
}
