// A picture map: one image with places marked on it (a town, a temple district).

import type { ReactNode } from "react";
import type { PanZoom } from "./usePanZoom.ts";
import { type MapView, PLACE } from "../../../shared/types.ts";

export const PIN_BLANK = { w: 1200, h: 800 };
export const pinSize = (map: MapView): { w: number; h: number } => map.image ?? PIN_BLANK;

export function PinMap(props: {
	map: MapView;
	isDm: boolean;
	base: string;
	pz: PanZoom;
	selectedId: string | null;
	draft: { x: number; y: number } | null;
	onPickPlace: (id: string) => void;
	onPickEmpty: (x: number, y: number) => void;
}): ReactNode {
	const { map, pz } = props;
	const { w, h } = pinSize(map);
	const r = Math.max(w, h) / 55;
	return (
		<svg
			ref={pz.ref}
			className="map-svg"
			{...pz.handlers}
			onClick={(e) => {
				if (pz.wasDrag()) return;
				const p = pz.toWorld(e.clientX, e.clientY);
				if (p.x >= 0 && p.y >= 0 && p.x <= w && p.y <= h) props.onPickEmpty(p.x / w, p.y / h);
			}}
		>
			<g transform={pz.transform}>
				<rect x={0} y={0} width={w} height={h} className="pin-blank" />
				{map.image?.fileId ? (
					<image href={`${props.base}/files/${map.image.fileId}`} x={0} y={0} width={w} height={h} preserveAspectRatio="none" />
				) : (
					<text x={w / 2} y={h / 2} className="pin-hint" fontSize={h / 22}>
						{props.isDm ? "No picture yet. Add one with “Name and picture”." : "No picture of this place yet."}
					</text>
				)}
				{map.places.map((p) => {
					if (p.x === null || p.y === null) return null;
					const rumoured = p.stage === PLACE.rumoured && !props.isDm;
					return (
						<g
							key={p.id}
							transform={`translate(${p.x * w} ${p.y * h})`}
							className={`pin stage-${p.stage}${props.selectedId === p.id ? " selected" : ""}`}
							onClick={(e) => {
								e.stopPropagation();
								if (!pz.wasDrag()) props.onPickPlace(p.id);
							}}
						>
							<circle r={r} />
							<text fontSize={r * 1.1} y={r * 0.38}>
								{rumoured ? "?" : p.icon || p.name.slice(0, 1).toUpperCase()}
							</text>
							{!rumoured && (
								<text className="pin-name" fontSize={r * 0.8} y={r * 2.1}>
									{p.name}
								</text>
							)}
							{map.party?.placeId === p.id && (
								<text className="pin-party" fontSize={r * 1.2} x={r * 1.1} y={-r * 0.7}>
									⚑
								</text>
							)}
						</g>
					);
				})}
				{props.draft && <circle className="pin-draft" cx={props.draft.x * w} cy={props.draft.y * h} r={r} />}
			</g>
		</svg>
	);
}
