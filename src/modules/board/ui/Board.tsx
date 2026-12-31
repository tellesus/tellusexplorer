// "Where next?": everything the party could follow up, and who wants to. Rumours and
// places come from the library and the map; anyone can add a lead of their own.

import { type ReactNode, useState } from "react";
import { api, useLoad } from "../../../web/api.ts";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { Link } from "../../../web/router.tsx";
import { Empty, ErrorLine, Prose, useAction } from "../../../web/ui.tsx";
import type { BoardView, LeadView } from "../rules.ts";

const SOURCE: Record<LeadView["source"], string> = { lead: "Lead", rumour: "Rumour", place: "On the map" };

export function Board(): ReactNode {
	const { base, path, isDm, realDm, campaign } = useCampaign();
	const board = useLoad<BoardView>(`${base}/board`, ["lead.", "lore.", "place.", "board."]);
	const act = useAction();
	const [title, setTitle] = useState("");
	const [note, setNote] = useState("");
	const [editing, setEditing] = useState<{ id: string; title: string; note: string } | null>(null);
	const canWrite = campaign.role !== "spectator" && realDm === isDm;
	const leads = board.data?.leads ?? [];
	const done = board.data?.done ?? [];
	const send = (fn: () => Promise<unknown>): Promise<boolean> =>
		act.run(async () => {
			await fn();
			await board.reload();
		});
	const idOf = (l: LeadView): string => l.key.slice(5);

	return (
		<>
			<p className="muted">
				Every rumour still unsettled, every place heard of or left unfinished, and any lead someone has written down. Mark the ones you want to chase{isDm ? ": the list is sorted by how many want each." : ", so the DM knows what to get ready."}
			</p>
			{canWrite && (
				<form
					className="card board-add"
					onSubmit={(e) => {
						e.preventDefault();
						void send(async () => {
							await api("POST", `${base}/leads`, { title, note });
							setTitle("");
							setNote("");
						});
					}}
				>
					<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Add a lead: “Come back with rope”" aria-label="A lead" />
					<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="A note, if it needs one" aria-label="A note" />
					<button className="primary small" disabled={!title.trim() || act.busy}>
						Add
					</button>
				</form>
			)}
			<ErrorLine error={act.error ?? board.error?.message ?? null} />
			{board.data && leads.length === 0 && <Empty>Nothing to follow up yet. Rumours the party hears and places it finds will gather here.</Empty>}

			{leads.map((l) => (
				<article key={l.key} className={`card board-lead${l.iAmIn ? " in" : ""}`}>
					<div className="row">
						<button
							className={l.iAmIn ? "chip on board-star" : "chip board-star"}
							aria-pressed={l.iAmIn}
							disabled={!canWrite || act.busy}
							title={l.iAmIn ? "You want to follow this. Click to change your mind." : "Mark this as something you want to follow"}
							onClick={() => void send(() => api("POST", `${base}/board/interest`, { key: l.key, on: !l.iAmIn }))}
						>
							★ {l.interested.length || ""}
						</button>
						<h3 className="grow">
							{l.link ? <Link to={l.link.to === "library" ? `${path}/library/${l.link.id}` : `${path}/map/${l.link.id}${l.link.hex ? `?hex=${l.link.hex}` : ""}`}>{l.title}</Link> : l.title}
						</h3>
						<span className="chip quiet">{l.source === "lead" && l.by ? `Lead · ${l.by}` : SOURCE[l.source]}</span>
						{l.secret && <span className="chip secret">{l.secret === "you" ? "Only you know this" : `Known only to ${l.secret}`}</span>}
					</div>
					{editing?.id === l.key ? (
						<div className="stack">
							<input value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} maxLength={120} aria-label="The lead" />
							<textarea rows={2} value={editing.note} onChange={(e) => setEditing({ ...editing, note: e.target.value })} maxLength={1000} aria-label="A note" />
							<div className="row tight">
								<button
									className="primary small"
									disabled={!editing.title.trim() || act.busy}
									onClick={() =>
										void send(async () => {
											await api("PATCH", `${base}/leads/${idOf(l)}`, { title: editing.title, note: editing.note });
											setEditing(null);
										})
									}
								>
									Save
								</button>
								<button className="ghost small" onClick={() => setEditing(null)}>
									Cancel
								</button>
							</div>
						</div>
					) : (
						l.note && <Prose text={l.note} linkBase={`${path}/library`} />
					)}
					{l.interested.length > 0 && <p className="muted small">Wanted by {l.interested.join(", ")}</p>}
					{l.source === "lead" && l.mine && canWrite && editing?.id !== l.key && (
						<div className="row tight">
							<button className="ghost small" onClick={() => setEditing({ id: l.key, title: l.title, note: l.rawNote ?? l.note })}>
								Edit
							</button>
							<button className="ghost small" disabled={act.busy} onClick={() => void send(() => api("PATCH", `${base}/leads/${idOf(l)}`, { done: true }))}>
								Cross it off
							</button>
							<button
								className="ghost small danger"
								disabled={act.busy}
								onClick={() => {
									if (window.confirm(`Delete the lead “${l.title}”?`)) void send(() => api("DELETE", `${base}/leads/${idOf(l)}`));
								}}
							>
								Delete
							</button>
						</div>
					)}
				</article>
			))}

			{done.length > 0 && (
				<details className="board-done">
					<summary>Crossed off ({done.length})</summary>
					{done.map((l) => (
						<div key={l.key} className="row">
							<span className="grow">
								<s>{l.title}</s> <span className="muted small">{l.by}</span>
							</span>
							{l.mine && canWrite && (
								<button className="ghost small" disabled={act.busy} onClick={() => void send(() => api("PATCH", `${base}/leads/${idOf(l)}`, { done: false }))}>
									Put it back
								</button>
							)}
						</div>
					))}
				</details>
			)}
		</>
	);
}
