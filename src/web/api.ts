// Talking to the server. Every change carries the X-TX header the server insists on,
// and every read carries the DM's "view as" choice, if one is set.

import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error {
	status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

let viewAs: string | null = null;
const listeners = new Set<() => void>();
export const getViewAs = (): string | null => viewAs;
export function setViewAs(v: string | null): void {
	viewAs = v;
	for (const l of listeners) l();
}
export function useViewAs(): string | null {
	const [, tick] = useState(0);
	useEffect(() => {
		const l = (): void => tick((n) => n + 1);
		listeners.add(l);
		return () => void listeners.delete(l);
	}, []);
	return viewAs;
}

async function finish<T>(res: Response): Promise<T> {
	if (!res.ok) {
		let message = `The server said ${res.status}.`;
		try {
			const j = (await res.json()) as { error?: string };
			if (j.error) message = j.error;
		} catch {
			// not JSON
		}
		throw new ApiError(res.status, message);
	}
	return (await res.json()) as T;
}

/** Names this open page, so the server can tell it which changes were its own (see live.ts). */
export const TAB = Math.random().toString(36).slice(2, 12);

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
	const headers: Record<string, string> = {};
	if (method === "GET") {
		if (viewAs) headers["X-View-As"] = viewAs;
	} else {
		headers["X-TX"] = "1";
		headers["X-Tab"] = TAB;
		headers["Content-Type"] = "application/json";
	}
	return finish<T>(await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
}

export async function sendForm<T = unknown>(path: string, form: FormData): Promise<T> {
	return finish<T>(await fetch(path, { method: "POST", headers: { "X-TX": "1", "X-Tab": TAB }, body: form }));
}

export interface Loaded<T> {
	data: T | null;
	error: ApiError | null;
	loading: boolean;
	reload: () => Promise<void>;
}

// ---------- news from the server ----------
// The campaign page keeps a line open to the server (src/web/live.ts) and calls
// `announce` with the kind of each thing that happens. A list that named the kinds it
// cares about fetches itself again, so nobody has to reload the page.

const news = new Set<(kind: string) => void>();
export function announce(kind: string): void {
	for (const l of [...news]) l(kind);
}
/** Hear every kind of news; returns how to stop. */
export function onNews(fn: (kind: string) => void): () => void {
	news.add(fn);
	return () => void news.delete(fn);
}

/**
 * Fetch something and keep it; fetch again when the path or the "view as" choice changes,
 * and when something happens whose kind starts with one of `live` ("lore.", "map.").
 */
export function useLoad<T>(path: string | null, live?: readonly string[]): Loaded<T> {
	const as = useViewAs();
	const [state, setState] = useState<{ data: T | null; error: ApiError | null; loading: boolean }>({ data: null, error: null, loading: !!path });
	const latest = useRef(0);
	const fetchIt = useCallback(
		async (quiet: boolean) => {
			if (!path) return;
			const mine = ++latest.current;
			try {
				const data = await api<T>("GET", path);
				if (mine === latest.current) setState({ data, error: null, loading: false });
			} catch (e) {
				const error = e instanceof ApiError ? e : new ApiError(0, "Could not reach the server.");
				// A refresh nobody asked for keeps what is on screen through a hiccup, but not once the server says it is no longer theirs to see.
				if (quiet && error.status !== 403 && error.status !== 404) return;
				if (mine === latest.current) setState({ data: null, error, loading: false });
			}
		},
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[path, as],
	);
	const reload = useCallback(() => fetchIt(false), [fetchIt]);
	useEffect(() => {
		if (!path) {
			setState({ data: null, error: null, loading: false });
			return;
		}
		setState((s) => ({ ...s, loading: true }));
		void reload();
	}, [path, reload]);
	const liveKey = live?.join("|") ?? "";
	useEffect(() => {
		if (!path || !liveKey) return;
		const prefixes = liveKey.split("|");
		let timer = 0;
		let stale = false;
		const go = (): void => {
			// Several things at once (a turn, a batch of reveals) are one fetch; a hidden tab waits until it is looked at.
			window.clearTimeout(timer);
			timer = window.setTimeout(() => {
				if (document.hidden) stale = true;
				else void fetchIt(true);
			}, 250);
		};
		const onNews = (kind: string): void => {
			if (kind === "*" || prefixes.some((p) => p === "*" || kind.startsWith(p))) go();
		};
		const onShow = (): void => {
			if (!document.hidden && stale) {
				stale = false;
				void fetchIt(true);
			}
		};
		news.add(onNews);
		document.addEventListener("visibilitychange", onShow);
		return () => {
			window.clearTimeout(timer);
			news.delete(onNews);
			document.removeEventListener("visibilitychange", onShow);
		};
	}, [path, liveKey, fetchIt]);
	return { ...state, reload };
}

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : "Something went wrong.");
