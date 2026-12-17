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

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
	const headers: Record<string, string> = {};
	if (method === "GET") {
		if (viewAs) headers["X-View-As"] = viewAs;
	} else {
		headers["X-TX"] = "1";
		headers["Content-Type"] = "application/json";
	}
	return finish<T>(await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
}

export async function sendForm<T = unknown>(path: string, form: FormData): Promise<T> {
	return finish<T>(await fetch(path, { method: "POST", headers: { "X-TX": "1" }, body: form }));
}

export interface Loaded<T> {
	data: T | null;
	error: ApiError | null;
	loading: boolean;
	reload: () => Promise<void>;
}

/** Fetch something and keep it; fetch again when the path or the "view as" choice changes. */
export function useLoad<T>(path: string | null): Loaded<T> {
	const as = useViewAs();
	const [state, setState] = useState<{ data: T | null; error: ApiError | null; loading: boolean }>({ data: null, error: null, loading: !!path });
	const latest = useRef(0);
	const reload = useCallback(async () => {
		if (!path) return;
		const mine = ++latest.current;
		try {
			const data = await api<T>("GET", path);
			if (mine === latest.current) setState({ data, error: null, loading: false });
		} catch (e) {
			if (mine === latest.current) setState({ data: null, error: e instanceof ApiError ? e : new ApiError(0, "Could not reach the server."), loading: false });
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [path, as]);
	useEffect(() => {
		if (!path) {
			setState({ data: null, error: null, loading: false });
			return;
		}
		setState((s) => ({ ...s, loading: true }));
		void reload();
	}, [path, reload]);
	return { ...state, reload };
}

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : "Something went wrong.");
