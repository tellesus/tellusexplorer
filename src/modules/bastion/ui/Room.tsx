// How one facility looks: its painted room when there is one, and a plain labelled
// floor when there is not (so a facility without art still stands and can be moved).

import type { ReactNode } from "react";
import { type Space, artFor } from "../rules.ts";

const hue = (s: string): number => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
const initials = (name: string): string =>
	name
		.replace(/[^A-Za-z ]/g, "")
		.split(" ")
		.filter(Boolean)
		.map((w) => w[0])
		.join("")
		.slice(0, 2)
		.toUpperCase();

/** A room drawn on the plan, `size` world units across, turned `r` quarter turns. */
export function Room(props: { art: string; space: Space; name: string; size: number; r?: number }): ReactNode {
	const { size } = props;
	const url = artFor(props.art, props.space);
	const turn = `rotate(${(props.r ?? 0) * 90} ${size / 2} ${size / 2})`;
	return (
		<>
			<rect className="room-shadow" x={size * 0.03} y={size * 0.05} width={size} height={size} rx={5} />
			{url ? (
				<image className="room-art" href={url} width={size} height={size} preserveAspectRatio="xMidYMid slice" transform={turn} />
			) : (
				<g transform={turn}>
					<rect width={size} height={size} rx={5} fill={`hsl(${hue(props.art)} 22% 26%)`} />
					<rect x={size * 0.07} y={size * 0.07} width={size * 0.86} height={size * 0.86} rx={3} fill={`hsl(${hue(props.art)} 26% 34%)`} />
					<rect x={size * 0.42} y={size * 0.93} width={size * 0.16} height={size * 0.07} fill="#6b4a2a" />
				</g>
			)}
			{!url && (
				<text className="room-glyph" x={size / 2} y={size / 2} fontSize={size * 0.34} textAnchor="middle" dominantBaseline="central">
					{initials(props.name)}
				</text>
			)}
			<rect className="room-frame" width={size} height={size} rx={5} />
		</>
	);
}

/** The same picture as a small square for lists and cards. */
export function Thumb(props: { art: string; space: Space; name: string; className?: string }): ReactNode {
	const url = artFor(props.art, props.space);
	return url ? (
		<img className={`thumb ${props.className ?? ""}`} src={url} alt="" loading="lazy" draggable={false} />
	) : (
		<span className={`thumb plain ${props.className ?? ""}`} style={{ background: `hsl(${hue(props.art)} 26% 30%)` }}>
			{initials(props.name)}
		</span>
	);
}
