// The Journal tab: the DM's session recaps, and everyone's own notes.

import { type ReactNode, useState } from "react";
import type { JournalView } from "../../../shared/types.ts";
import { api, useLoad } from "../../../web/api.ts";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { Empty, ErrorLine, Prose, useAction, when } from "../../../web/ui.tsx";

function NoteForm(props: { initial?: JournalView; onSave: (v: { title: string; body: string; shared: boolean }) => Promise<void>; onCancel?: () => void; recap?: boolean }): ReactNode {
	const [title, setTitle] = useState(props.initial?.title ?? "");
	const [body, setBody] = useState(props.initial?.rawBody ?? props.initial?.body ?? "");
	const [priv, setPriv] = useState(props.initial ? !props.initial.shared : false);
	const act = useAction();
	return (
		<div className="note-form">
			<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="A title, if you like" maxLength={120} />
			<textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What you want to remember…" />
			<div className="row">
				{!props.recap && (
					<label className="check small">
						<input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} />
						<span>Only I can see it</span>
					</label>
				)}
				<span className="spacer" />
				{props.onCancel && (
					<button className="ghost small" onClick={props.onCancel}>
						Cancel
					</button>
				)}
				<button
					className="primary small"
					disabled={act.busy || !body.trim()}
					onClick={() =>
						void act.run(async () => {
							await props.onSave({ title, body, shared: !priv });
							if (!props.initial) {
								setTitle("");
								setBody("");
							}
						})
					}
				>
					{props.initial ? "Save" : "Add to the journal"}
				</button>
			</div>
			<ErrorLine error={act.error} />
		</div>
	);
}

export function JournalPage(): ReactNode {
	const { base, path, isDm, realDm, campaign } = useCampaign();
	const journal = useLoad<{ entries: JournalView[] }>(`${base}/journal`, ["journal.", "session.", "lore."]);
	const [editing, setEditing] = useState<string | null>(null);
	const act = useAction();
	const canWrite = campaign.role !== "spectator" && realDm === isDm;
	const entries = journal.data?.entries ?? [];

	return (
		<>
			<h1>Journal</h1>
			<p className="muted">Session recaps from your DM, and notes anyone at the table has written.</p>
			{canWrite && (
				<section className="card">
					<h2>Write a note</h2>
					<NoteForm
						onSave={async (v) => {
							await api("POST", `${base}/journal`, v);
							await journal.reload();
						}}
					/>
				</section>
			)}
			{journal.data && entries.length === 0 && <Empty>The journal is empty. Recaps appear here when a session ends.</Empty>}
			{entries.map((j) => {
				const mayEdit = canWrite && (j.mine || (isDm && j.kind === "recap"));
				return (
					<article key={j.id} className={`card journal-entry ${j.kind}`}>
						<header>
							<h2>{j.title || (j.kind === "recap" ? "Recap" : "Note")}</h2>
							<span className="muted small">
								{j.kind === "recap" ? "Recap" : j.mine ? "You" : j.author} · {when(j.createdAt)}
								{!j.shared && " · private"}
							</span>
						</header>
						{editing === j.id ? (
							<NoteForm
								initial={j}
								recap={j.kind === "recap"}
								onCancel={() => setEditing(null)}
								onSave={async (v) => {
									await api("PATCH", `${base}/journal/${j.id}`, v);
									setEditing(null);
									await journal.reload();
								}}
							/>
						) : (
							<Prose text={j.body} linkBase={`${path}/library`} />
						)}
						{mayEdit && editing !== j.id && (
							<div className="row">
								<button className="ghost small" onClick={() => setEditing(j.id)}>
									Edit
								</button>
								<button
									className="ghost small danger"
									disabled={act.busy}
									onClick={() => {
										if (!window.confirm("Delete this journal entry?")) return;
										void act.run(async () => {
											await api("DELETE", `${base}/journal/${j.id}`);
											await journal.reload();
										});
									}}
								>
									Delete
								</button>
							</div>
						)}
					</article>
				);
			})}
			<ErrorLine error={act.error} />
		</>
	);
}
