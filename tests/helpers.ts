import { exports } from "cloudflare:workers";

export interface Client {
	name: string;
	userId: string;
	get: (path: string, headers?: Record<string, string>) => Promise<{ status: number; text: string; json: any }>;
	send: (method: string, path: string, body?: unknown) => Promise<{ status: number; text: string; json: any }>;
	form: (path: string, form: FormData) => Promise<{ status: number; json: any }>;
	raw: (path: string, init?: RequestInit) => Promise<Response>;
}

const ORIGIN = "http://localhost";

async function finish(res: Response): Promise<{ status: number; text: string; json: any }> {
	const text = await res.text();
	let json: any = null;
	try {
		json = JSON.parse(text);
	} catch {
		// not JSON
	}
	return { status: res.status, text, json };
}

/** Signs a made-up person in through the local-only login and returns a little browser for them. */
export async function signIn(name: string): Promise<Client> {
	const login = await exports.default.fetch(`${ORIGIN}/api/auth/dev`, { method: "POST", headers: { "X-TX": "1", "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
	if (login.status !== 200) throw new Error(`login failed: ${login.status}`);
	const cookie = (login.headers.get("Set-Cookie") ?? "").split(";")[0]!;
	const raw = (path: string, init: RequestInit = {}): Promise<Response> =>
		exports.default.fetch(`${ORIGIN}${path}`, { ...init, headers: { Cookie: cookie, ...(init.headers as Record<string, string> | undefined) } });
	const me = await finish(await raw("/api/me"));
	return {
		name,
		userId: me.json.user.id,
		get: async (path, headers) => finish(await raw(path, { headers })),
		send: async (method, path, body) => finish(await raw(path, { method, headers: { "X-TX": "1", "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })),
		form: async (path, form) => finish(await raw(path, { method: "POST", headers: { "X-TX": "1" }, body: form })),
		raw: (path, init) => raw(path, init),
	};
}

/** Like send, but the call must succeed. */
export async function ok(c: Client, method: string, path: string, body?: unknown): Promise<any> {
	const r = await c.send(method, path, body);
	if (r.status !== 200) throw new Error(`${method} ${path} -> ${r.status} ${r.text}`);
	return r.json;
}

export const tinyPng = (): File =>
	new File([Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (ch) => ch.charCodeAt(0))], "t.png", { type: "image/png" });
