// Drag to move, wheel or pinch to zoom. The map is drawn in its own units ("world")
// and this hook holds where the screen sits over it: screen = (world - (x, y)) * k.

import { type PointerEvent as RPointerEvent, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export interface View {
	x: number;
	y: number;
	k: number;
}
export interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface PanZoom {
	ref: RefObject<SVGSVGElement | null>;
	view: View;
	transform: string;
	/** True if the pointer moved far enough since it went down that this is a drag, not a click. */
	wasDrag: () => boolean;
	toWorld: (clientX: number, clientY: number) => { x: number; y: number };
	zoomBy: (factor: number) => void;
	fit: () => void;
	/** Put a point of the map in the middle of the screen, zooming in if it is drawn smaller than `minK`. */
	centerOn: (x: number, y: number, minK?: number) => void;
	handlers: {
		onPointerDown: (e: RPointerEvent<SVGSVGElement>) => void;
		onPointerMove: (e: RPointerEvent<SVGSVGElement>) => void;
		onPointerUp: (e: RPointerEvent<SVGSVGElement>) => void;
		onPointerCancel: (e: RPointerEvent<SVGSVGElement>) => void;
	};
}

interface Options {
	/** Return false to keep a one-finger or left-button drag for something else (a brush). */
	canPan?: (e: RPointerEvent<SVGSVGElement>) => boolean;
	onStroke?: (world: { x: number; y: number }, phase: "start" | "move" | "end") => void;
}

export function usePanZoom(bounds: Box, fitKey: string, options: Options = {}): PanZoom {
	const ref = useRef<SVGSVGElement | null>(null);
	const [view, setView] = useState<View>({ x: bounds.x, y: bounds.y, k: 1 });
	const viewRef = useRef(view);
	viewRef.current = view;
	const boundsRef = useRef(bounds);
	boundsRef.current = bounds;
	const pointers = useRef(new Map<number, { x: number; y: number }>());
	const gesture = useRef<{ kind: "pan" | "stroke" | "pinch" | null; moved: number; dist: number }>({ kind: null, moved: 0, dist: 0 });
	const opts = useRef(options);
	opts.current = options;

	const fit = useCallback(() => {
		const el = ref.current;
		if (!el) return;
		const r = el.getBoundingClientRect();
		const b = boundsRef.current;
		if (r.width < 2 || r.height < 2 || b.w <= 0 || b.h <= 0) return;
		const k = Math.min(r.width / b.w, r.height / b.h) * 0.94;
		setView({ k, x: b.x + b.w / 2 - r.width / (2 * k), y: b.y + b.h / 2 - r.height / (2 * k) });
	}, []);

	useLayoutEffect(() => {
		fit();
	}, [fit, fitKey]);

	const centerOn = useCallback((x: number, y: number, minK = 0) => {
		const r = ref.current?.getBoundingClientRect();
		if (!r || r.width < 2 || r.height < 2) return;
		setView((v) => {
			const k = Math.max(v.k, minK);
			return { k, x: x - r.width / (2 * k), y: y - r.height / (2 * k) };
		});
	}, []);

	const toWorld = useCallback((clientX: number, clientY: number) => {
		const r = ref.current!.getBoundingClientRect();
		const v = viewRef.current;
		return { x: (clientX - r.left) / v.k + v.x, y: (clientY - r.top) / v.k + v.y };
	}, []);

	const zoomAt = useCallback((clientX: number, clientY: number, factor: number) => {
		const el = ref.current;
		if (!el) return;
		const r = el.getBoundingClientRect();
		setView((v) => {
			const k = Math.min(40, Math.max(0.02, v.k * factor));
			const wx = (clientX - r.left) / v.k + v.x;
			const wy = (clientY - r.top) / v.k + v.y;
			return { k, x: wx - (clientX - r.left) / k, y: wy - (clientY - r.top) / k };
		});
	}, []);

	// React registers wheel listeners as passive, so the page would scroll too.
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		const onWheel = (e: WheelEvent): void => {
			e.preventDefault();
			zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
		};
		el.addEventListener("wheel", onWheel, { passive: false });
		return () => el.removeEventListener("wheel", onWheel);
	}, [zoomAt]);

	const end = (e: RPointerEvent<SVGSVGElement>): void => {
		pointers.current.delete(e.pointerId);
		if (gesture.current.kind === "stroke") opts.current.onStroke?.(toWorld(e.clientX, e.clientY), "end");
		if (pointers.current.size === 0) gesture.current.kind = null;
		else if (pointers.current.size === 1) gesture.current.kind = "pan";
	};

	return {
		ref,
		view,
		transform: `translate(${-view.x * view.k} ${-view.y * view.k}) scale(${view.k})`,
		wasDrag: () => gesture.current.moved > 5,
		toWorld,
		zoomBy: (factor) => {
			const r = ref.current?.getBoundingClientRect();
			if (r) zoomAt(r.left + r.width / 2, r.top + r.height / 2, factor);
		},
		fit,
		centerOn,
		handlers: {
			onPointerDown: (e) => {
				pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
				if (pointers.current.size === 2) {
					const [a, b] = [...pointers.current.values()];
					gesture.current = { kind: "pinch", moved: 99, dist: Math.hypot(a!.x - b!.x, a!.y - b!.y) };
					return;
				}
				const stroke = e.button === 0 && opts.current.canPan && !opts.current.canPan(e);
				gesture.current = { kind: stroke ? "stroke" : "pan", moved: 0, dist: 0 };
				if (stroke) {
					e.currentTarget.setPointerCapture(e.pointerId);
					opts.current.onStroke?.(toWorld(e.clientX, e.clientY), "start");
				}
			},
			onPointerMove: (e) => {
				const prev = pointers.current.get(e.pointerId);
				if (!prev) return;
				const dx = e.clientX - prev.x;
				const dy = e.clientY - prev.y;
				pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
				const g = gesture.current;
				if (g.kind === "pinch" && pointers.current.size === 2) {
					const [a, b] = [...pointers.current.values()];
					const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
					if (g.dist > 0) zoomAt((a!.x + b!.x) / 2, (a!.y + b!.y) / 2, dist / g.dist);
					g.dist = dist;
					return;
				}
				g.moved += Math.abs(dx) + Math.abs(dy);
				if (g.kind === "stroke") {
					opts.current.onStroke?.(toWorld(e.clientX, e.clientY), "move");
				} else if (g.kind === "pan" && g.moved > 5) {
					// A pointer that has already gone (lifted mid-move) cannot be captured; the drag just ends.
					try {
						if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId);
					} catch {
						// nothing to hold on to
					}
					setView((v) => ({ ...v, x: v.x - dx / v.k, y: v.y - dy / v.k }));
				}
			},
			onPointerUp: end,
			onPointerCancel: end,
		},
	};
}
