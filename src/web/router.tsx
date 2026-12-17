// A very small router: the address bar is the state.

import { type MouseEvent, type ReactNode, useEffect, useState } from "react";

const listeners = new Set<() => void>();

export function navigate(path: string, replace = false): void {
	if (path === window.location.pathname + window.location.search) return;
	if (replace) window.history.replaceState(null, "", path);
	else window.history.pushState(null, "", path);
	for (const l of listeners) l();
}

export function usePath(): string {
	const [path, setPath] = useState(window.location.pathname);
	useEffect(() => {
		const l = (): void => setPath(window.location.pathname);
		listeners.add(l);
		window.addEventListener("popstate", l);
		return () => {
			listeners.delete(l);
			window.removeEventListener("popstate", l);
		};
	}, []);
	return path;
}

export function Link(props: { to: string; className?: string; children: ReactNode; title?: string }): ReactNode {
	const onClick = (e: MouseEvent): void => {
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
		e.preventDefault();
		navigate(props.to);
	};
	return (
		<a href={props.to} className={props.className} title={props.title} onClick={onClick}>
			{props.children}
		</a>
	);
}
