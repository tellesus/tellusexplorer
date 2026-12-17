// The types every route shares, and the small helpers they all use.

import type { Context } from "hono";
import type { z } from "zod";
import type { Role } from "../shared/types.ts";

export interface AppEnv {
	DB: D1Database;
	FILES: R2Bucket;
	DISCORD_CLIENT_ID?: string;
	DISCORD_CLIENT_SECRET?: string;
	DEV_LOGIN?: string;
}

export interface UserRow {
	id: string;
	discord_id: string;
	name: string;
	avatar_url: string | null;
}

/**
 * Who is looking. A DM who is previewing "as a player" has isDm false and the
 * player's id (or null for "the party"), so every route answers exactly as it would
 * for that player. Previews apply to reading only; changes always use the real role.
 */
export interface Viewer {
	userId: string | null;
	realUserId: string;
	role: Role;
	realRole: Role;
	isDm: boolean;
	name: string;
}

export type App = { Bindings: AppEnv; Variables: { user: UserRow; viewer: Viewer } };
export type Ctx = Context<App>;

export class HttpError extends Error {
	status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}
export const badRequest = (m: string): HttpError => new HttpError(400, m);
export const notFound = (m = "Not found."): HttpError => new HttpError(404, m);
export const forbidden = (m = "Only the DM can do that."): HttpError => new HttpError(403, m);

/** Read and check a JSON body. A wrong shape is a 400 with the first thing wrong. */
export async function readBody<S extends z.ZodType>(c: Ctx, schema: S): Promise<z.infer<S>> {
	let json: unknown;
	try {
		json = await c.req.json();
	} catch {
		throw badRequest("The request was not valid JSON.");
	}
	const parsed = schema.safeParse(json);
	if (!parsed.success) {
		const issue = parsed.error.issues[0];
		throw badRequest(issue ? `${issue.path.join(".") || "request"}: ${issue.message}` : "The request was not understood.");
	}
	return parsed.data;
}

export function requireDm(c: Ctx): Viewer {
	const v = c.get("viewer");
	if (!v.isDm) throw forbidden();
	return v;
}

/** Players and DMs may write; spectators only read. */
export function requireWriter(c: Ctx): Viewer {
	const v = c.get("viewer");
	if (v.role === "spectator") throw forbidden("Spectators can only read.");
	return v;
}

export const cid = (c: Ctx): string => c.req.param("cid") ?? "";
