// The controls for moving a campaign: bringing one in from a file (the home page), and
// backing up, copying or deleting the one you are in (the Table tab).

import { type ReactNode, useState } from "react";
import type { ImportMode } from "../../shared/transfer.ts";
import { api, errorText } from "../api.ts";
import { navigate } from "../router.tsx";
import { type Source, bringIn, buildBundle, saveAs, sourceFromCampaign, sourceFromFile } from "../transfer.ts";
import { ErrorLine, Field, Modal } from "../ui.tsx";

function ModeChoice(props: { mode: ImportMode; onChange: (m: ImportMode) => void }): ReactNode {
	return (
		<div className="field">
			<span className="field-label">What to bring</span>
			<label className="check">
				<input type="radio" name="import-mode" checked={props.mode === "template"} onChange={() => props.onChange("template")} />
				<span>
					A fresh start for a new group. <span className="muted">Maps, places, lore, items, downtime, puzzle boxes, factions and clocks come across, all of it hidden again. Characters, the journal, what was explored and everything else that happened in play is left behind.</span>
				</span>
			</label>
			<label className="check">
				<input type="radio" name="import-mode" checked={props.mode === "backup"} onChange={() => props.onChange("backup")} />
				<span>
					Everything, as it was. <span className="muted">The whole campaign, play and all. People who already share a campaign with you are seated again; anyone else gets back what was theirs when they accept a new invitation.</span>
				</span>
			</label>
		</div>
	);
}

/** Runs an import and reports on it; shared by the file card and the copy dialog. */
function useBringIn(): { busy: boolean; said: string; error: string | null; run: (get: () => Promise<Source>, mode: ImportMode, name: string) => Promise<void> } {
	const [busy, setBusy] = useState(false);
	const [said, setSaid] = useState("");
	const [error, setError] = useState<string | null>(null);
	const run = async (get: () => Promise<Source>, mode: ImportMode, name: string): Promise<void> => {
		setBusy(true);
		setError(null);
		try {
			setSaid("Reading the campaign…");
			const done = await bringIn(await get(), mode, name, setSaid);
			if (done.lost > 0) window.alert(`The campaign is in, but ${done.lost} of its pictures could not be brought across. You can upload those again.`);
			navigate(`/c/${done.id}/table`);
		} catch (e) {
			setError(errorText(e));
			setSaid("");
		} finally {
			setBusy(false);
		}
	};
	return { busy, said, error, run };
}

export function ImportCard(): ReactNode {
	const [source, setSource] = useState<Source | null>(null);
	const [name, setName] = useState("");
	const [mode, setMode] = useState<ImportMode>("template");
	const [fileError, setFileError] = useState<string | null>(null);
	const job = useBringIn();
	const choose = async (file: File | undefined): Promise<void> => {
		setSource(null);
		setFileError(null);
		if (!file) return;
		try {
			const s = await sourceFromFile(file);
			setSource(s);
			setName(String(s.data.campaign.name ?? ""));
		} catch (e) {
			setFileError(errorText(e));
		}
	};
	return (
		<section className="card">
			<h2>Bring in a campaign from a file</h2>
			<p className="muted">A backup downloaded from a campaign's Table tab, here or on another copy of this site. It always becomes a new campaign with you as its DM; nothing you already have is changed.</p>
			<input type="file" accept=".tellus,.json,application/json" disabled={job.busy} onChange={(e) => void choose(e.target.files?.[0])} aria-label="A campaign file" />
			<ErrorLine error={fileError} />
			{source && (
				<>
					<p className="small">
						{String(source.data.campaign.name ?? "A campaign")}
						{source.data.exportedAt ? `, saved ${new Date(source.data.exportedAt).toLocaleDateString()}` : ""}: {source.pictures.length ? `${source.pictures.length} pictures with it.` : "no pictures in this file, so the new campaign will have none."}
					</p>
					<Field label="Call it">
						<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
					</Field>
					<ModeChoice mode={mode} onChange={setMode} />
					<div className="row">
						<button className="primary" disabled={job.busy || !name.trim()} onClick={() => void job.run(async () => source, mode, name)}>
							Bring it in
						</button>
						{job.said && <span className="muted">{job.said}</span>}
					</div>
				</>
			)}
			<ErrorLine error={job.error} />
		</section>
	);
}

export function CopyDialog(props: { base: string; name: string; onClose: () => void }): ReactNode {
	const [name, setName] = useState(`${props.name} (copy)`.slice(0, 80));
	const [mode, setMode] = useState<ImportMode>("template");
	const job = useBringIn();
	return (
		<Modal title="Make a copy of this campaign" onClose={() => !job.busy && props.onClose()}>
			<p className="muted">The copy is a campaign of its own, with you as its DM. This one is not changed.</p>
			<Field label="Call the copy">
				<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
			</Field>
			<ModeChoice mode={mode} onChange={setMode} />
			<ErrorLine error={job.error} />
			<div className="row">
				{job.said && <span className="muted">{job.said}</span>}
				<span className="spacer" />
				<button disabled={job.busy} onClick={props.onClose}>
					Cancel
				</button>
				<button className="primary" disabled={job.busy || !name.trim()} onClick={() => void job.run(() => sourceFromCampaign(props.base), mode, name)}>
					Make the copy
				</button>
			</div>
		</Modal>
	);
}

/** "Download a backup", with or without pictures. */
export function BackupButtons(props: { base: string; name: string }): ReactNode {
	const [said, setSaid] = useState("");
	const [busy, setBusy] = useState(false);
	const safe = props.name.replace(/[^\w -]+/g, "").trim().replace(/\s+/g, "-") || "campaign";
	const bundle = async (): Promise<void> => {
		setBusy(true);
		try {
			const { blob, missing } = await buildBundle(props.base, setSaid);
			saveAs(blob, `${safe}.tellus`);
			setSaid(missing ? `Saved, though ${missing} pictures could not be read.` : "Saved.");
		} catch (e) {
			setSaid(errorText(e));
		} finally {
			setBusy(false);
		}
	};
	return (
		<>
			<button disabled={busy} onClick={() => void bundle()} title="One file holding the whole campaign and every picture in it. Bring it back in from the home page, here or on another copy of this site.">
				Download a backup
			</button>
			<a className="button ghost" href={`${props.base}/export`} download={`${safe}.json`} title="The same, as plain JSON you can read, without the pictures">
				Without pictures
			</a>
			{said && <span className="muted small">{said}</span>}
		</>
	);
}

export function DeleteDialog(props: { base: string; name: string; onClose: () => void }): ReactNode {
	const [typed, setTyped] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const go = async (): Promise<void> => {
		setBusy(true);
		setError(null);
		try {
			await api("DELETE", props.base, { name: typed });
			navigate("/");
		} catch (e) {
			setError(errorText(e));
			setBusy(false);
		}
	};
	return (
		<Modal title="Delete this campaign" onClose={() => !busy && props.onClose()}>
			<p>
				This removes <strong>{props.name}</strong> for everyone, for good: its maps, lore, characters, bastions, journal and pictures. It cannot be undone. Download a backup first if there is any chance you will want it.
			</p>
			<Field label="Type the campaign's name to confirm">
				<input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
			</Field>
			<ErrorLine error={error} />
			<div className="row">
				<span className="spacer" />
				<button disabled={busy} onClick={props.onClose}>
					Keep it
				</button>
				<button className="danger" disabled={busy || typed.trim() !== props.name.trim()} onClick={() => void go()}>
					Delete it for good
				</button>
			</div>
		</Modal>
	);
}
