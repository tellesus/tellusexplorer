// Small shared pieces of interface.

import { type ReactNode, useEffect, useState } from "react";
import { errorText } from "./api.ts";
import { Link } from "./router.tsx";

export function Modal(props: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }): ReactNode {
	useEffect(() => {
		const onKey = (e: KeyboardEvent): void => {
			if (e.key === "Escape") props.onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [props]);
	return (
		<div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
			<div className={`modal${props.wide ? " wide" : ""}`} role="dialog" aria-label={props.title}>
				<header>
					<h2>{props.title}</h2>
					<button className="ghost" onClick={props.onClose} aria-label="Close">
						✕
					</button>
				</header>
				<div className="modal-body">{props.children}</div>
			</div>
		</div>
	);
}

export function Field(props: { label: string; hint?: string; children: ReactNode }): ReactNode {
	return (
		<label className="field">
			<span className="field-label">{props.label}</span>
			{props.children}
			{props.hint && <span className="field-hint">{props.hint}</span>}
		</label>
	);
}

/** Runs something that talks to the server, showing "working" and any error. */
export function useAction(): { busy: boolean; error: string | null; run: (fn: () => Promise<void>) => Promise<boolean>; clear: () => void } {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const run = async (fn: () => Promise<void>): Promise<boolean> => {
		setBusy(true);
		setError(null);
		try {
			await fn();
			return true;
		} catch (e) {
			setError(errorText(e));
			return false;
		} finally {
			setBusy(false);
		}
	};
	return { busy, error, run, clear: () => setError(null) };
}

export const ErrorLine = (props: { error: string | null }): ReactNode => (props.error ? <p className="error">{props.error}</p> : null);

export const Empty = (props: { children: ReactNode }): ReactNode => <div className="empty">{props.children}</div>;

export const when = (ms: number): string => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
export const whenExact = (ms: number): string => new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

// ---------- text ----------
// Lore and journal text is plain text with a little markup: blank lines make paragraphs,
// "# " a heading, "- " a list, **bold**, *italic*, and [[links]] to library entries.
// It is turned into elements here; no HTML from the server is ever inserted as HTML.

const INLINE = /(\*\*[^*]+\*\*|\*[^*]+\*|\[\[#[^\]|]+\|[^\]]+\]\]|\[\[\?\]\]|\[\[![^\]]+\]\])/g;

function inline(text: string, linkBase: string | undefined, key: string): ReactNode[] {
	return text.split(INLINE).map((part, i) => {
		const k = `${key}.${i}`;
		if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={k}>{part.slice(2, -2)}</strong>;
		if (part.startsWith("[[#")) {
			const [id, shown] = part.slice(3, -2).split("|");
			return linkBase ? (
				<Link key={k} to={`${linkBase}/${id}`} className="lore-link">
					{shown}
				</Link>
			) : (
				<span key={k}>{shown}</span>
			);
		}
		if (part === "[[?]]")
			return (
				<span key={k} className="lore-unknown" title="Something you have not discovered yet">
					???
				</span>
			);
		if (part.startsWith("[[!"))
			return (
				<span key={k} className="lore-missing" title="No entry has this title">
					{part.slice(3, -2)}
				</span>
			);
		if (part.startsWith("*") && part.endsWith("*") && part.length > 2) return <em key={k}>{part.slice(1, -1)}</em>;
		return part;
	});
}

export function Prose(props: { text: string; linkBase?: string }): ReactNode {
	const blocks = props.text.replace(/\r\n/g, "\n").split(/\n{2,}/);
	return (
		<div className="prose">
			{blocks.map((block, i) => {
				const lines = block.split("\n");
				if (lines.every((l) => l.startsWith("- "))) {
					return (
						<ul key={i}>
							{lines.map((l, j) => (
								<li key={j}>{inline(l.slice(2), props.linkBase, `${i}.${j}`)}</li>
							))}
						</ul>
					);
				}
				if (block.startsWith("# ")) return <h3 key={i}>{inline(block.slice(2), props.linkBase, `${i}`)}</h3>;
				return (
					<p key={i}>
						{lines.map((l, j) => (
							<span key={j}>
								{j > 0 && <br />}
								{inline(l, props.linkBase, `${i}.${j}`)}
							</span>
						))}
					</p>
				);
			})}
		</div>
	);
}
