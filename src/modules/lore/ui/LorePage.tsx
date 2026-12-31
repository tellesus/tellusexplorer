// The Library tab. Players read what they have found; the DM writes entries and
// chooses who learns each stage of them.

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { LORE_CATEGORIES, type LoreEntryView, isDmRole } from "../../../shared/types.ts";
import { api, getViewAs, sendForm, useLoad } from "../../../web/api.ts";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { Link, navigate } from "../../../web/router.tsx";
import { Empty, ErrorLine, Field, Modal, Prose, useAction } from "../../../web/ui.tsx";

interface LoreResponse {
	entries: LoreEntryView[];
	raw?: Record<string, string>;
}

const rumourText = (e: LoreEntryView): string | null => (!e.isRumour ? null : e.rumourState === "confirmed" ? "Rumour, since confirmed" : e.rumourState === "debunked" ? "Rumour, proven false" : "Rumour");

export function LorePage(props: { entryId?: string }): ReactNode {
	const { base, path, isDm } = useCampaign();
	const lore = useLoad<LoreResponse>(`${base}/lore`, ["lore."]);
	const [q, setQ] = useState("");
	const [category, setCategory] = useState("");
	const [editing, setEditing] = useState<null | "new" | string>(null);
	const act = useAction();
	const [imported, setImported] = useState<string | null>(null);
	const toldSeen = useRef(false);

	// Opening the library counts as having seen what is new (the badges stay for this visit).
	useEffect(() => {
		if (isDm || getViewAs() || toldSeen.current || !lore.data?.entries.some((e) => e.isNew)) return;
		toldSeen.current = true;
		void api("POST", `${base}/lore/seen`).catch(() => undefined);
	}, [lore.data, isDm, base]);

	const entries = lore.data?.entries ?? [];
	const shown = useMemo(() => {
		const needle = q.trim().toLowerCase();
		return entries.filter((e) => {
			if (category && e.category !== category) return false;
			if (!needle) return true;
			return e.title.toLowerCase().includes(needle) || e.tags.some((t) => t.toLowerCase().includes(needle)) || e.stages.some((s) => s.body.toLowerCase().includes(needle));
		});
	}, [entries, q, category]);
	const categories = useMemo(() => LORE_CATEGORIES.filter((c) => entries.some((e) => e.category === c)), [entries]);
	const current = props.entryId ? (entries.find((e) => e.id === props.entryId) ?? null) : null;

	if (!lore.data) return <p className="muted">{lore.error ? lore.error.message : "Opening the library…"}</p>;

	return (
		<div className={`library${props.entryId ? " reading" : ""}`}>
			<div className="library-list">
				<h1>Library</h1>
				<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search what you know" aria-label="Search the library" />
				{categories.length > 1 && (
					<div className="chips filter">
						<button className={category === "" ? "chip on" : "chip"} onClick={() => setCategory("")}>
							All
						</button>
						{categories.map((c) => (
							<button key={c} className={category === c ? "chip on" : "chip"} onClick={() => setCategory(c)}>
								{c}
							</button>
						))}
					</div>
				)}
				{isDm && (
					<div className="row wrap">
						<button className="primary" onClick={() => setEditing("new")}>
							Write an entry
						</button>
						<button
							disabled={act.busy}
							title="The history of Tellus and its gods, from your handouts. Arrives hidden; skips titles you already have."
							onClick={() =>
								void act.run(async () => {
									const r = await api<{ added: number }>("POST", `${base}/lore/import-pack`, { pack: "tellus" });
									setImported(r.added ? `${r.added} entries brought in, all hidden.` : "You already have all of it.");
									await lore.reload();
								})
							}
						>
							Bring in the lore of Tellus
						</button>
					</div>
				)}
				{imported && <p className="note">{imported}</p>}
				<ErrorLine error={act.error} />
				{entries.length === 0 && <Empty>{isDm ? "Nothing written yet." : "The party has not learned anything yet. What you discover will be kept here."}</Empty>}
				{entries.length > 0 && shown.length === 0 && <Empty>Nothing matches.</Empty>}
				<ul className="entry-list">
					{shown.map((e) => {
						const partyStages = e.stages.filter((s) => s.audiences?.includes("party")).length;
						const anyone = e.stages.some((s) => (s.audiences?.length ?? 0) > 0);
						return (
							<li key={e.id}>
								<Link to={`${path}/library/${e.id}`} className={current?.id === e.id ? "entry active" : "entry"}>
									<span className="entry-title">
										{e.title}
										{e.isNew && <span className="chip live">New</span>}
										{e.stages.some((s) => s.secret) && <span className="chip secret">Secret</span>}
									</span>
									<span className="muted small">
										{e.category}
										{rumourText(e) && ` · ${rumourText(e)}`}
										{isDm && ` · ${partyStages === e.stages.length ? "party knows all" : partyStages > 0 ? `party knows ${partyStages} of ${e.stages.length}` : anyone ? "known to some" : "hidden"}`}
									</span>
								</Link>
							</li>
						);
					})}
				</ul>
			</div>

			<div className="library-read">
				{props.entryId && (
					<Link to={`${path}/library`} className="button small back">
						← Library
					</Link>
				)}
				{current ? (
					<Entry entry={current} reload={lore.reload} onEdit={() => setEditing(current.id)} />
				) : props.entryId ? (
					<Empty>That entry is not in your library.</Empty>
				) : (
					<Empty>Choose an entry to read it.</Empty>
				)}
			</div>

			{editing && (
				<EntryEditor
					entry={editing === "new" ? null : (entries.find((e) => e.id === editing) ?? null)}
					raw={lore.data.raw ?? {}}
					onClose={() => setEditing(null)}
					onDone={async (id) => {
						await lore.reload();
						navigate(`${path}/library/${id}`);
					}}
				/>
			)}
		</div>
	);
}

function Entry(props: { entry: LoreEntryView; reload: () => Promise<void>; onEdit: () => void }): ReactNode {
	const e = props.entry;
	const { base, path, isDm, realDm, campaign } = useCampaign();
	const act = useAction();
	const players = campaign.members.filter((m) => !isDmRole(m.role));
	const run = (fn: () => Promise<unknown>): void =>
		void act.run(async () => {
			await fn();
			await props.reload();
		});
	const reveal = (stageId: string, audience: string, on: boolean): void => run(() => api("POST", `${base}/lore/${e.id}/reveal`, { stageId, audience, on }));

	return (
		<article className="entry-read">
			<h1>{e.title}</h1>
			<p className="chips">
				<span className="chip">{e.category}</span>
				{rumourText(e) && <span className={`chip rumour-${e.rumourState}`}>{rumourText(e)}</span>}
				{e.tags.map((t) => (
					<span key={t} className="chip quiet">
						{t}
					</span>
				))}
			</p>
			{isDm && (
				<div className="row wrap">
					<button className="small" onClick={props.onEdit}>
						Edit
					</button>
					<button className="small" disabled={act.busy} onClick={() => run(() => Promise.all(e.stages.filter((s) => !s.audiences?.includes("party")).map((s) => api("POST", `${base}/lore/${e.id}/reveal`, { stageId: s.id, audience: "party", on: true }))))}>
						Reveal all of it to the party
					</button>
					<button
						className="ghost small danger"
						disabled={act.busy}
						onClick={() => {
							if (!window.confirm(`Delete "${e.title}"? This cannot be undone.`)) return;
							void act.run(async () => {
								await api("DELETE", `${base}/lore/${e.id}`);
								navigate(`${path}/library`);
								await props.reload();
							});
						}}
					>
						Delete
					</button>
				</div>
			)}
			{e.artFileId && <img className="art" src={`${base}/files/${e.artFileId}`} alt="" />}
			{isDm && e.dmNotes && <p className="dm-note">{e.dmNotes}</p>}
			{e.stages.map((s) => {
				const party = s.audiences?.includes("party") ?? false;
				return (
					<section key={s.id} className={`stage${isDm && !s.audiences?.length ? " unrevealed" : ""}${s.secret ? " secret" : ""}`}>
						{s.label && <h2>{s.label}</h2>}
						{s.secret && (
							<p className="secret-bar">
								Only you know this.
								{campaign.role !== "spectator" && realDm === isDm && (
									<button
										className="small"
										disabled={act.busy}
										onClick={() => {
											if (window.confirm("Tell the whole party? This cannot be taken back.")) run(() => api("POST", `${base}/lore/${e.id}/share`, { stageId: s.id }));
										}}
									>
										Tell the party
									</button>
								)}
							</p>
						)}
						<Prose text={s.body} linkBase={`${path}/library`} />
						{isDm && (
							<div className="reveal-row">
								<span className="muted small">Known to:</span>
								<button className={party ? "chip on" : "chip"} disabled={act.busy} onClick={() => reveal(s.id, "party", !party)}>
									{party ? "✓ " : ""}The party
								</button>
								{players.map((m) => {
									const on = s.audiences?.includes(m.userId) ?? false;
									return (
										<button key={m.userId} className={on ? "chip on secret" : "chip"} disabled={act.busy} title={on ? `Take this back from ${m.name}` : `Reveal this to ${m.name} alone`} onClick={() => reveal(s.id, m.userId, !on)}>
											{on ? "✓ " : ""}
											{m.name}
										</button>
									);
								})}
							</div>
						)}
					</section>
				);
			})}
			<ErrorLine error={act.error} />
		</article>
	);
}

interface StageDraft {
	id?: string;
	label: string;
	body: string;
	/** How hard research finds this stage. Null: only the DM reveals it. */
	researchDc?: number | null;
}

function EntryEditor(props: { entry: LoreEntryView | null; raw: Record<string, string>; onClose: () => void; onDone: (id: string) => Promise<void> }): ReactNode {
	const { base } = useCampaign();
	const e = props.entry;
	const [title, setTitle] = useState(e?.title ?? "");
	const [category, setCategory] = useState(e?.category ?? "Other");
	const [tags, setTags] = useState(e?.tags.join(", ") ?? "");
	const [isRumour, setIsRumour] = useState(e?.isRumour ?? false);
	const [rumourState, setRumourState] = useState(e?.rumourState ?? "unconfirmed");
	const [dmNotes, setDmNotes] = useState(e?.dmNotes ?? "");
	const [artFileId, setArtFileId] = useState<string | null>(e?.artFileId ?? null);
	const [stages, setStages] = useState<StageDraft[]>(e ? e.stages.map((s) => ({ id: s.id, label: s.label, body: props.raw[s.id] ?? s.body, researchDc: s.researchDc ?? null })) : [{ label: "", body: "" }]);
	const act = useAction();

	const setStage = (i: number, patch: Partial<StageDraft>): void => setStages((list) => list.map((s, j) => (j === i ? { ...s, ...patch } : s)));
	const move = (i: number, by: number): void =>
		setStages((list) => {
			const next = [...list];
			const [s] = next.splice(i, 1);
			next.splice(i + by, 0, s!);
			return next;
		});

	const save = (): void =>
		void act.run(async () => {
			const body = {
				title,
				category,
				tags: tags
					.split(",")
					.map((t) => t.trim())
					.filter(Boolean),
				isRumour,
				rumourState,
				dmNotes,
				artFileId,
				stages,
			};
			const id = e ? (await api("PATCH", `${base}/lore/${e.id}`, body), e.id) : (await api<{ id: string }>("POST", `${base}/lore`, body)).id;
			await props.onDone(id);
			props.onClose();
		});

	return (
		<Modal title={e ? `Edit ${e.title}` : "A new entry"} onClose={props.onClose} wide>
			<div className="two">
				<Field label="Title">
					<input value={title} onChange={(ev) => setTitle(ev.target.value)} maxLength={120} autoFocus />
				</Field>
				<Field label="Shelf">
					<select value={category} onChange={(ev) => setCategory(ev.target.value)}>
						{LORE_CATEGORIES.map((c) => (
							<option key={c} value={c}>
								{c}
							</option>
						))}
					</select>
				</Field>
			</div>
			<Field label="Tags" hint="Separated by commas. Players see them with the entry.">
				<input value={tags} onChange={(ev) => setTags(ev.target.value)} />
			</Field>
			<div className="row wrap">
				<label className="check">
					<input type="checkbox" checked={isRumour} onChange={(ev) => setIsRumour(ev.target.checked)} />
					<span>This is a rumour (it may not be true)</span>
				</label>
				{isRumour && (
					<select value={rumourState} onChange={(ev) => setRumourState(ev.target.value as LoreEntryView["rumourState"])} aria-label="What became of the rumour">
						<option value="unconfirmed">Not yet settled</option>
						<option value="confirmed">Turned out true</option>
						<option value="debunked">Turned out false</option>
					</select>
				)}
			</div>
			<p className="muted small">
				An entry is told in stages, for example a rumour, then what is commonly known, then the truth. You reveal each stage separately. Blank lines make paragraphs; **bold**, *italic*, “# ” for a heading, “- ” for a list. Write [[Another
				Entry’s Title]] to link to it: a reader who has not found that entry sees “???” instead.
			</p>
			{stages.map((s, i) => (
				<div key={s.id ?? `new${i}`} className="stage-edit">
					<div className="row">
						<input className="grow" value={s.label} onChange={(ev) => setStage(i, { label: ev.target.value })} placeholder={`Stage ${i + 1} heading (optional): “Common knowledge”, “The truth”…`} maxLength={60} />
						<button className="ghost small" disabled={i === 0} onClick={() => move(i, -1)} title="Move up">
							↑
						</button>
						<button className="ghost small" disabled={i === stages.length - 1} onClick={() => move(i, 1)} title="Move down">
							↓
						</button>
						<button className="ghost small danger" disabled={stages.length === 1} onClick={() => setStages((list) => list.filter((_, j) => j !== i))} title="Remove this stage (anyone who knew it forgets it)">
							✕
						</button>
					</div>
					<textarea rows={6} value={s.body} onChange={(ev) => setStage(i, { body: ev.target.value })} />
					<label className="row small research-dc" title="A character doing research in downtime, who rolls this or better, reveals this stage to the party. Stages are found in order.">
						<span className="muted">Research can find this at difficulty</span>
						<input className="fx-num" type="number" min={1} max={40} value={s.researchDc ?? ""} onChange={(ev) => setStage(i, { researchDc: ev.target.value === "" ? null : Math.max(1, Math.min(40, Number(ev.target.value) || 1)) })} placeholder="—" aria-label="Research difficulty" />
						<span className="muted">(empty: only you reveal it)</span>
					</label>
				</div>
			))}
			<button className="small" disabled={stages.length >= 12} onClick={() => setStages((list) => [...list, { label: "", body: "" }])}>
				Add a stage
			</button>
			<Field label="Your notes" hint="Never shown to players.">
				<textarea rows={3} value={dmNotes} onChange={(ev) => setDmNotes(ev.target.value)} />
			</Field>
			<Field label="Picture" hint="Up to 5 MB. Shown to anyone who knows any stage of the entry.">
				<input
					type="file"
					accept="image/png,image/jpeg,image/webp,image/gif"
					onChange={(ev) => {
						const file = ev.target.files?.[0];
						if (!file) return;
						void act.run(async () => {
							const form = new FormData();
							form.set("file", file);
							form.set("purpose", "lore-art");
							setArtFileId((await sendForm<{ id: string }>(`${base}/files`, form)).id);
						});
					}}
				/>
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
				<button className="primary" disabled={act.busy || !title.trim()} onClick={save}>
					Save entry
				</button>
				<button className="ghost" onClick={props.onClose}>
					Cancel
				</button>
			</div>
			<ErrorLine error={act.error} />
		</Modal>
	);
}
