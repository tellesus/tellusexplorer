// A campaign as a file: what the export writes and the import reads. The plain file is
// JSON (every row of every table, no pictures). The bundle (.tellus) is the same JSON
// followed by the pictures themselves; it is put together and taken apart in the browser,
// so the server never has to hold a whole campaign's pictures at once.

export const EXPORT_FORMAT = "tellus-explorer/1";
export const BUNDLE_MAGIC = "TELLUS-BUNDLE/1";

export type Cell = string | number | boolean | null;
export type ExportRow = Record<string, Cell>;
export interface ExportFile {
	format: string;
	exportedAt?: string;
	campaign: ExportRow;
	[table: string]: unknown;
}

/** One picture inside a bundle. `key` is "f/<file id>" or "t/<map id>/<col>_<row>". */
export interface BundleBlob {
	key: string;
	type: string;
	size: number;
}

export type ImportMode = "template" | "backup";
export interface ImportResult {
	id: string;
	/** Old id to new id, for the pictures that follow. */
	files: Record<string, string>;
	maps: Record<string, string>;
}
