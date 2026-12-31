// Moving a campaign around, from the browser's side: reading a campaign file, packing a
// campaign with its pictures into one file, and bringing a campaign in. The pictures go
// through the browser one at a time, so the server never handles a whole campaign at once.

import { BUNDLE_MAGIC, type BundleBlob, EXPORT_FORMAT, type ExportFile, type ExportRow, type ImportMode, type ImportResult } from "../shared/transfer.ts";
import { TAB, api, sendForm } from "./api.ts";

/** One picture that belongs to a campaign, and how to get hold of it. */
export interface Picture {
	/** "f/<file id>" or "t/<map id>/<col>_<row>". */
	key: string;
	type: string;
	get: () => Promise<Blob | null>;
}
export interface Source {
	data: ExportFile;
	pictures: Picture[];
}
export type Progress = (text: string) => void;

const rowsOf = (data: ExportFile, table: string): ExportRow[] => (Array.isArray(data[table]) ? (data[table] as ExportRow[]) : []);

async function fetchBlob(url: string): Promise<Blob | null> {
	try {
		const res = await fetch(url);
		return res.ok ? await res.blob() : null;
	} catch {
		return null;
	}
}

/** Runs the jobs a few at a time, in order of starting. */
async function pool<T>(items: T[], width: number, job: (item: T, index: number) => Promise<void>): Promise<void> {
	let next = 0;
	await Promise.all(
		Array.from({ length: Math.min(width, items.length) }, async () => {
			while (next < items.length) {
				const i = next++;
				await job(items[i]!, i);
			}
		}),
	);
}

/** A campaign you run on this site, read straight from the server. */
export async function sourceFromCampaign(base: string): Promise<Source> {
	const data = await api<ExportFile>("GET", `${base}/export`);
	const version = new Map(rowsOf(data, "maps").map((m) => [String(m.id), Number(m.tiles_version ?? 0)]));
	const pictures: Picture[] = [
		...rowsOf(data, "files").map((f): Picture => ({ key: `f/${f.id}`, type: String(f.content_type), get: () => fetchBlob(`${base}/files/${f.id}`) })),
		...rowsOf(data, "map_tiles").map((t): Picture => ({ key: `t/${t.map_id}/${t.col}_${t.row}`, type: "image/webp", get: () => fetchBlob(`${base}/maps/${t.map_id}/tiles/${version.get(String(t.map_id)) ?? 0}/${t.col}/${t.row}`) })),
	];
	return { data, pictures };
}

/** A campaign file someone chose: either the plain backup, or the bundle with its pictures. */
export async function sourceFromFile(file: File): Promise<Source> {
	const head = await file.slice(0, 80).text();
	let data: ExportFile;
	let pictures: Picture[] = [];
	if (head.startsWith(`${BUNDLE_MAGIC}\n`)) {
		const lengthLine = head.slice(BUNDLE_MAGIC.length + 1).split("\n")[0] ?? "";
		const length = Number(lengthLine);
		const start = BUNDLE_MAGIC.length + 1 + lengthLine.length + 1;
		if (!Number.isInteger(length) || length <= 0 || start + length > file.size) throw new Error("That file is cut short or damaged.");
		data = JSON.parse(await file.slice(start, start + length).text()) as ExportFile;
		let at = start + length;
		const blobs = Array.isArray(data.blobs) ? (data.blobs as BundleBlob[]) : [];
		delete data.blobs;
		pictures = blobs.map((b) => {
			const from = at;
			at += b.size;
			return { key: b.key, type: b.type, get: async () => (from + b.size <= file.size ? file.slice(from, from + b.size, b.type) : null) };
		});
	} else {
		try {
			data = JSON.parse(await file.text()) as ExportFile;
		} catch {
			throw new Error("That is not a campaign file.");
		}
	}
	if (!data || data.format !== EXPORT_FORMAT || !data.campaign) throw new Error("That is not a campaign file this site can read.");
	return { data, pictures };
}

/** Packs a campaign and all its pictures into one file to keep or carry to another site. */
export async function buildBundle(base: string, say: Progress): Promise<{ blob: Blob; missing: number }> {
	say("Reading the campaign…");
	const { data, pictures } = await sourceFromCampaign(base);
	const got: Array<{ key: string; blob: Blob } | null> = new Array(pictures.length).fill(null);
	let done = 0;
	await pool(pictures, 4, async (p, i) => {
		const blob = await p.get();
		if (blob) got[i] = { key: p.key, blob };
		say(`Gathering pictures: ${++done} of ${pictures.length}`);
	});
	const kept = got.filter((g): g is { key: string; blob: Blob } => g !== null);
	const blobs: BundleBlob[] = kept.map((g) => ({ key: g.key, type: g.blob.type || "application/octet-stream", size: g.blob.size }));
	const json = new TextEncoder().encode(JSON.stringify({ ...data, blobs }));
	return { blob: new Blob([`${BUNDLE_MAGIC}\n${json.length}\n`, json, ...kept.map((g) => g.blob)], { type: "application/octet-stream" }), missing: pictures.length - kept.length };
}

export function saveAs(blob: Blob, name: string): void {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Makes a new campaign from a source. Returns its id, and how many pictures could not be brought. */
export async function bringIn(source: Source, mode: ImportMode, name: string, say: Progress): Promise<{ id: string; lost: number }> {
	say("Writing the campaign…");
	const withPictures = source.pictures.length > 0;
	const res = await api<ImportResult>("POST", "/api/import", { mode, name: name.trim() || undefined, pictures: withPictures, data: source.data });
	if (!withPictures) return { id: res.id, lost: 0 };
	const base = `/api/campaigns/${res.id}`;
	let lost = 0;
	let done = 0;
	const total = source.pictures.length;
	const tick = (): void => say(`Bringing pictures: ${++done} of ${total}`);

	// Whole pictures, each into the row that is waiting for it. One the new campaign has no row for is not wanted.
	await pool(
		source.pictures.filter((p) => p.key.startsWith("f/")),
		3,
		async (p) => {
			const id = res.files[p.key.slice(2)];
			const blob = id ? await p.get() : null;
			if (id && blob) {
				const put = await fetch(`${base}/files/${id}`, { method: "PUT", headers: { "X-TX": "1", "X-Tab": TAB, "Content-Type": p.type }, body: blob }).catch(() => null);
				if (!put?.ok) lost++;
			} else if (id) lost++;
			tick();
		},
	);

	// The slices of each map picture, a batch at a time.
	const versions = new Map(rowsOf(source.data, "maps").map((m) => [String(m.id), Number(m.tiles_version ?? 0)]));
	const byMap = new Map<string, Picture[]>();
	for (const p of source.pictures) {
		if (!p.key.startsWith("t/")) continue;
		const mapId = p.key.split("/")[1]!;
		byMap.set(mapId, [...(byMap.get(mapId) ?? []), p]);
	}
	for (const [oldMap, tiles] of byMap) {
		const mapId = res.maps[oldMap];
		for (let i = 0; i < tiles.length; i += 30) {
			const batch = tiles.slice(i, i + 30);
			const form = new FormData();
			form.set("version", String(versions.get(oldMap) ?? 0));
			let any = false;
			for (const p of batch) {
				const blob = mapId ? await p.get() : null;
				if (blob) {
					form.set(`t_${p.key.split("/")[2]}`, new File([blob], "slice", { type: blob.type || p.type }));
					any = true;
				} else if (mapId) lost++;
				tick();
			}
			if (any && mapId) await sendForm(`${base}/maps/${mapId}/tiles`, form).catch(() => (lost += batch.length));
		}
	}
	say("Tidying up…");
	await api("POST", `${base}/files/tidy`, {});
	return { id: res.id, lost };
}
