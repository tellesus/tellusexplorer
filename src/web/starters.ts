// Bringing a ready-made region into a campaign from the browser. The server lays out
// the map, places and library; the region's pictures and music ship with the site, so
// the browser then hands each one to the campaign's own storage and hangs it in place.

import { api, sendForm } from "./api.ts";

interface Attach {
	kind: "place" | "lore" | "ambience";
	id: string;
	file: string;
}
const PURPOSE = { place: "place-art", lore: "lore-art", ambience: "map-ambience" } as const;

export async function bringInRegion(base: string, starterId: string): Promise<{ mapId: string }> {
	const made = await api<{ mapId: string; attach: Attach[] }>("POST", `${base}/starters/${starterId}`);
	for (const a of made.attach) {
		try {
			const res = await fetch(`/starters/${starterId}/${a.file}`);
			const type = res.headers.get("Content-Type") ?? "";
			// A missing file comes back as the site's own page, not a picture.
			if (!res.ok || type.startsWith("text/html")) continue;
			const form = new FormData();
			form.set("file", new File([await res.blob()], a.file, { type }));
			form.set("purpose", PURPOSE[a.kind]);
			const { id } = await sendForm<{ id: string }>(`${base}/files`, form);
			await api("POST", `${base}/starters/${starterId}/attach`, { kind: a.kind, id: a.id, fileId: id });
		} catch {
			// The region is in; a picture that would not copy can be added by hand later.
		}
	}
	return { mapId: made.mapId };
}
