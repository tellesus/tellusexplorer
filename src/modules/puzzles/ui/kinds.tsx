// How each kind of puzzle looks: the piece a player works, and the settings the DM
// fills in. The player's piece is drawn from what the server sends, which never holds
// the answer; every move goes back to the server to be judged.

import { type ReactNode, useEffect, useRef, useState } from "react";
import { GLYPHS } from "../kinds/kind.ts";
import { press } from "../kinds/lattice.ts";
import { type RingsConfig, turn } from "../kinds/rings.ts";

type Move = (move: Record<string, unknown>) => void;
interface PlayerProps<V> {
	view: V;
	busy: boolean;
	/** False while the lock is seized, or for someone only looking. */
	live: boolean;
	onMove: Move;
}

const Glyph = (props: { i: number }): ReactNode => <span title={GLYPHS[props.i]?.name}>{GLYPHS[props.i]?.mark ?? "?"}</span>;

// ---------- riddle ----------

function RiddlePlayer(props: PlayerProps<{ prompt: string; tries: number }>): ReactNode {
	const [answer, setAnswer] = useState("");
	const say = (): void => {
		if (!answer.trim()) return;
		props.onMove({ answer });
		setAnswer("");
	};
	return (
		<div className="pz-riddle">
			<blockquote>{props.view.prompt}</blockquote>
			<div className="row">
				<input value={answer} onChange={(e) => setAnswer(e.target.value)} onKeyDown={(e) => e.key === "Enter" && say()} maxLength={100} placeholder="Your answer" disabled={!props.live} aria-label="Your answer" />
				<button className="primary" disabled={props.busy || !props.live || !answer.trim()} onClick={say}>
					Say it
				</button>
			</div>
			{props.view.tries > 0 && (
				<p className="muted small">
					{props.view.tries} wrong answer{props.view.tries === 1 ? "" : "s"} so far.
				</p>
			)}
		</div>
	);
}

// ---------- sequence ----------

function SequencePlayer(props: PlayerProps<{ symbols: number; length: number; guesses: Array<{ g: number[]; exact: number; near: number }> }>): ReactNode {
	const { view } = props;
	const [guess, setGuess] = useState<number[]>([]);
	return (
		<div className="pz-seq">
			{view.guesses.length > 0 && (
				<ol className="pz-tries">
					{view.guesses.map((t, i) => (
						<li key={i}>
							<span className="pz-studs small-studs">
								{t.g.map((s, j) => (
									<span className="stud" key={j}>
										<Glyph i={s} />
									</span>
								))}
							</span>
							<span className="pz-score" title="Right symbol in the right place / right symbol in the wrong place">
								<b>{t.exact}</b> in place · <b>{t.near}</b> out of place
							</span>
						</li>
					))}
				</ol>
			)}
			<div className="pz-slots" aria-label="The order you will press">
				{Array.from({ length: view.length }, (_, i) => (
					<span className={`stud slot${guess[i] === undefined ? " empty" : ""}`} key={i}>
						{guess[i] === undefined ? "" : <Glyph i={guess[i]!} />}
					</span>
				))}
				<button className="ghost small" disabled={guess.length === 0} onClick={() => setGuess(guess.slice(0, -1))} aria-label="Take back the last press">
					⌫
				</button>
			</div>
			<div className="pz-studs">
				{Array.from({ length: view.symbols }, (_, s) => (
					<button className="stud" key={s} disabled={!props.live || guess.length >= view.length} onClick={() => setGuess([...guess, s])} aria-label={GLYPHS[s]?.name}>
						<Glyph i={s} />
					</button>
				))}
			</div>
			<button
				className="primary"
				disabled={props.busy || !props.live || guess.length !== view.length}
				onClick={() => {
					props.onMove({ guess });
					setGuess([]);
				}}
			>
				Press them in this order
			</button>
		</div>
	);
}

// ---------- lattice ----------

function Lattice(props: { size: number; lit: number[]; onPress?: (cell: number) => void; disabled?: boolean }): ReactNode {
	return (
		<div className="pz-lattice" style={{ gridTemplateColumns: `repeat(${props.size}, 1fr)`, maxWidth: props.size * 64 }}>
			{Array.from({ length: props.size * props.size }, (_, cell) => (
				<button key={cell} className={props.lit.includes(cell) ? "rune lit" : "rune"} disabled={props.disabled || !props.onPress} onClick={() => props.onPress?.(cell)} aria-label={`Row ${Math.floor(cell / props.size) + 1}, column ${(cell % props.size) + 1}: ${props.lit.includes(cell) ? "lit" : "dark"}`}>
					{GLYPHS[(cell * 5 + 2) % GLYPHS.length]!.mark}
				</button>
			))}
		</div>
	);
}

function LatticePlayer(props: PlayerProps<{ size: number; lit: number[]; moves: number }>): ReactNode {
	return (
		<div className="pz-center">
			<Lattice size={props.view.size} lit={props.view.lit} onPress={(cell) => props.onMove({ cell })} disabled={props.busy || !props.live} />
			<div className="row">
				<span className="muted small">
					{props.view.lit.length} lit · {props.view.moves} press{props.view.moves === 1 ? "" : "es"}
				</span>
				<button className="small" disabled={props.busy || !props.live || props.view.moves === 0} onClick={() => props.onMove({ reset: true })}>
					Start again
				</button>
			</div>
		</div>
	);
}

// ---------- rings ----------

function Rings(props: { sectors: number; rings: number[][]; rot: number[] }): ReactNode {
	const { sectors, rings, rot } = props;
	// The rings turn the short way round, so the angle drawn is kept unwrapped.
	const shown = useRef<{ rot: number[]; angle: number[] }>({ rot, angle: rot.map((r) => (r * 360) / sectors) });
	if (shown.current.rot !== rot) {
		const angle = rot.map((r, i) => {
			const was = shown.current.rot[i];
			if (was === undefined) return (r * 360) / sectors;
			let d = (r - was) % sectors;
			if (d > sectors / 2) d -= sectors;
			if (d < -sectors / 2) d += sectors;
			return (shown.current.angle[i] ?? 0) + (d * 360) / sectors;
		});
		shown.current = { rot, angle };
	}
	const outer = 150;
	const band = Math.min(34, 110 / rings.length);
	return (
		<svg className="pz-rings" viewBox="-170 -180 340 350" role="img" aria-label="The ring lock">
			<path d="M -9 -176 L 9 -176 L 0 -158 Z" className="notch" />
			{rings.map((ring, i) => {
				const r = outer - i * band;
				return (
					<g key={i} style={{ transform: `rotate(${shown.current.angle[i]}deg)`, transition: "transform 0.35s ease" }}>
						<circle r={r} className="ring-band" strokeWidth={band - 3} />
						{ring.map((g, j) => {
							const a = (j * 2 * Math.PI) / sectors;
							return (
								<text key={j} x={Math.sin(a) * r} y={-Math.cos(a) * r} transform={`rotate(${(j * 360) / sectors} ${Math.sin(a) * r} ${-Math.cos(a) * r})`} className="ring-glyph" style={{ fontSize: band * 0.62 }}>
									{GLYPHS[g]?.mark}
								</text>
							);
						})}
					</g>
				);
			})}
			<circle r={outer - rings.length * band + band / 2 - 4} className="ring-hub" />
			<line x1={0} y1={-outer - band / 2} x2={0} y2={-(outer - rings.length * band + band / 2)} className="ring-line" />
		</svg>
	);
}

function RingButtons(props: { count: number; disabled: boolean; onTurn: (ring: number, dir: 1 | -1) => void }): ReactNode {
	return (
		<div className="pz-ring-buttons">
			{Array.from({ length: props.count }, (_, i) => (
				<div className="row" key={i}>
					<button className="small" disabled={props.disabled} onClick={() => props.onTurn(i, -1)} aria-label={`Turn ring ${i + 1} anticlockwise`}>
						↺
					</button>
					<span className="small">{i === 0 ? "Outer ring" : i === props.count - 1 ? "Inner ring" : props.count === 3 ? "Middle ring" : `Ring ${i + 1}`}</span>
					<button className="small" disabled={props.disabled} onClick={() => props.onTurn(i, 1)} aria-label={`Turn ring ${i + 1} clockwise`}>
						↻
					</button>
				</div>
			))}
		</div>
	);
}

function RingsPlayer(props: PlayerProps<{ sectors: number; rings: number[][]; rot: number[]; moves: number; key: number[] | null }>): ReactNode {
	const { view } = props;
	return (
		<div className="pz-center">
			{view.key ? (
				<p className="pz-key">
					Under the notch, from the outside in:{" "}
					{view.key.map((g, i) => (
						<span className="stud" key={i}>
							<Glyph i={g} />
						</span>
					))}
				</p>
			) : (
				<p className="muted small">Nothing on the box says which symbols belong under the notch. Set them as you believe, then try the latch.</p>
			)}
			<Rings sectors={view.sectors} rings={view.rings} rot={view.rot} />
			<RingButtons count={view.rings.length} disabled={props.busy || !props.live} onTurn={(ring, dir) => props.onMove({ ring, dir })} />
			<div className="row">
				<span className="muted small">
					{view.moves} turn{view.moves === 1 ? "" : "s"}
				</span>
				<button className="small" disabled={props.busy || !props.live || view.moves === 0} onClick={() => props.onMove({ reset: true })}>
					Start again
				</button>
				{!view.key && (
					<button className="primary small" disabled={props.busy || !props.live} onClick={() => props.onMove({ latch: true })}>
						Try the latch
					</button>
				)}
			</div>
		</div>
	);
}

export function KindPlayer(props: { kind: string; view: unknown; busy: boolean; live: boolean; onMove: Move }): ReactNode {
	const rest = { busy: props.busy, live: props.live, onMove: props.onMove };
	if (props.kind === "riddle") return <RiddlePlayer view={props.view as never} {...rest} />;
	if (props.kind === "sequence") return <SequencePlayer view={props.view as never} {...rest} />;
	if (props.kind === "lattice") return <LatticePlayer view={props.view as never} {...rest} />;
	if (props.kind === "rings") return <RingsPlayer view={props.view as never} {...rest} />;
	return <p className="muted">This puzzle is of a kind this page does not know how to draw.</p>;
}

// ---------- the DM's settings ----------

/** A puzzle of each kind to start an empty layer from. */
export function blankConfig(kind: string): unknown {
	if (kind === "sequence") return { symbols: 5, code: [0, 1, 2] };
	if (kind === "lattice") return { size: 3, lit: press(3, [], 4) };
	if (kind === "rings") {
		return {
			sectors: 6,
			rings: [
				[0, 1, 2, 3, 4, 5],
				[6, 7, 8, 9, 10, 11],
				[2, 5, 8, 11, 1, 4],
			],
			links: [
				[0, 1, 0],
				[0, 0, 0],
				[0, 0, 0],
			],
			start: [2, 5, 1],
			showKey: true,
		} satisfies RingsConfig;
	}
	return { prompt: "", answers: [] };
}

interface SettingsProps<C> {
	config: C;
	onChange: (c: C) => void;
}

function RiddleSettings(props: SettingsProps<{ prompt: string; answers: string[] }>): ReactNode {
	const { config, onChange } = props;
	// Kept as typed, so that a comma can be typed at all.
	const [answers, setAnswers] = useState(config.answers.join(", "));
	useEffect(() => setAnswers(config.answers.join(", ")), [config.prompt]); // eslint-disable-line react-hooks/exhaustive-deps
	return (
		<>
			<label className="field">
				<span className="field-label">What the box asks</span>
				<textarea rows={3} value={config.prompt} onChange={(e) => onChange({ ...config, prompt: e.target.value })} maxLength={2000} />
			</label>
			<label className="field">
				<span className="field-label">Answers it accepts</span>
				<input
					value={answers}
					onChange={(e) => {
						setAnswers(e.target.value);
						onChange({
							...config,
							answers: e.target.value
								.split(",")
								.map((a) => a.trim())
								.filter(Boolean),
						});
					}}
					placeholder="river, stream, the river"
				/>
				<span className="field-hint">With commas between. Capitals, punctuation and a leading "the" or "a" do not matter.</span>
			</label>
		</>
	);
}

function SequenceSettings(props: SettingsProps<{ symbols: number; code: number[] }>): ReactNode {
	const { config, onChange } = props;
	return (
		<>
			<label className="field">
				<span className="field-label">How many different symbols (3 to 8)</span>
				<input type="number" min={3} max={8} value={config.symbols} onChange={(e) => {
					const symbols = Math.max(3, Math.min(8, Number(e.target.value) || 3));
					onChange({ symbols, code: config.code.map((s) => Math.min(s, symbols - 1)) });
				}} />
			</label>
			<span className="field-label">The right order (3 to 6 presses)</span>
			<div className="pz-slots">
				{config.code.map((s, i) => (
					<span className="stud slot" key={i}>
						<Glyph i={s} />
					</span>
				))}
				<button className="ghost small" disabled={config.code.length === 0} onClick={() => onChange({ ...config, code: config.code.slice(0, -1) })} aria-label="Take back the last press">
					⌫
				</button>
			</div>
			<div className="pz-studs">
				{Array.from({ length: config.symbols }, (_, s) => (
					<button className="stud" key={s} disabled={config.code.length >= 6} onClick={() => onChange({ ...config, code: [...config.code, s] })} aria-label={GLYPHS[s]?.name}>
						<Glyph i={s} />
					</button>
				))}
			</div>
		</>
	);
}

function LatticeSettings(props: SettingsProps<{ size: number; lit: number[] }>): ReactNode {
	const { config, onChange } = props;
	return (
		<>
			<label className="field">
				<span className="field-label">Runes on a side (3 to 6)</span>
				<input type="number" min={3} max={6} value={config.size} onChange={(e) => onChange({ size: Math.max(3, Math.min(6, Number(e.target.value) || 3)), lit: [] })} />
			</label>
			<span className="field-label">Where it starts</span>
			<Lattice size={config.size} lit={config.lit} onPress={(cell) => onChange({ ...config, lit: press(config.size, config.lit, cell) })} />
			<div className="row">
				<span className="field-hint grow">Press runes to scramble it, as a player would. Set up this way it can always be solved: by pressing the same runes again.</span>
				<button className="small" onClick={() => onChange({ ...config, lit: [] })}>
					All dark
				</button>
			</div>
		</>
	);
}

function RingsSettings(props: SettingsProps<RingsConfig>): ReactNode {
	const { config, onChange } = props;
	const count = config.rings.length;
	const resize = (rings: number, sectors: number): void => {
		const list = Array.from({ length: rings }, (_, i) => Array.from({ length: sectors }, (_, j) => config.rings[i]?.[j] ?? (i * 5 + j * 7 + 1) % GLYPHS.length));
		onChange({
			...config,
			sectors,
			rings: list,
			links: Array.from({ length: rings }, (_, a) => Array.from({ length: rings }, (_, b) => config.links[a]?.[b] ?? 0)),
			start: Array.from({ length: rings }, (_, i) => (config.start[i] ?? i + 1) % sectors),
		});
	};
	const names = (i: number): string => (i === 0 ? "the outer ring" : i === count - 1 ? "the inner ring" : count === 3 ? "the middle ring" : `ring ${i + 1}`);
	return (
		<>
			<div className="two">
				<label className="field">
					<span className="field-label">Rings (2 to 4)</span>
					<input type="number" min={2} max={4} value={count} onChange={(e) => resize(Math.max(2, Math.min(4, Number(e.target.value) || 2)), config.sectors)} />
				</label>
				<label className="field">
					<span className="field-label">Symbols on each (4 to 10)</span>
					<input type="number" min={4} max={10} value={config.sectors} onChange={(e) => resize(count, Math.max(4, Math.min(10, Number(e.target.value) || 4)))} />
				</label>
			</div>
			<span className="field-label">Each ring's symbols. The first is the one that belongs under the notch; click a symbol to change it.</span>
			{config.rings.map((ring, i) => (
				<div className="pz-studs" key={i}>
					{ring.map((g, j) => (
						<button className={j === 0 ? "stud key" : "stud"} key={j} onClick={() => onChange({ ...config, rings: config.rings.map((r, a) => (a === i ? r.map((x, b) => (b === j ? (x + 1) % GLYPHS.length : x)) : r)) })} aria-label={`${names(i)}, symbol ${j + 1}: ${GLYPHS[g]?.name}`}>
							<Glyph i={g} />
						</button>
					))}
				</div>
			))}
			<span className="field-label">Gears: what else moves when a ring is turned</span>
			{config.rings.map((_, a) => (
				<div className="row wrap" key={a}>
					<span className="small gear-name">Turning {names(a)}</span>
					{config.rings.map((__, b) =>
						a === b ? null : (
							<select key={b} className="fx-short" value={config.links[a]?.[b] ?? 0} onChange={(e) => onChange({ ...config, links: config.links.map((row, x) => (x === a ? row.map((v, y) => (y === b ? Number(e.target.value) : v)) : row)) })} aria-label={`Effect on ${names(b)}`}>
								<option value={0}>leaves {names(b)}</option>
								<option value={1}>drags {names(b)} along</option>
								<option value={-1}>turns {names(b)} the other way</option>
							</select>
						),
					)}
				</div>
			))}
			<span className="field-label">Where it starts: turn the rings to scramble it</span>
			<div className="pz-center">
				<Rings sectors={config.sectors} rings={config.rings} rot={config.start} />
				<RingButtons count={count} disabled={false} onTurn={(ring, dir) => onChange({ ...config, start: turn(config, config.start, ring, dir) })} />
			</div>
			<label className="check">
				<input type="checkbox" checked={config.showKey} onChange={(e) => onChange({ ...config, showKey: e.target.checked })} />
				<span>The box shows which symbols belong under the notch, and opens by itself. Untick to make the party learn them elsewhere and try the latch.</span>
			</label>
		</>
	);
}

export function KindSettings(props: { kind: string; config: unknown; onChange: (c: unknown) => void }): ReactNode {
	const rest = { config: props.config as never, onChange: props.onChange as never };
	if (props.kind === "riddle") return <RiddleSettings {...rest} />;
	if (props.kind === "sequence") return <SequenceSettings {...rest} />;
	if (props.kind === "lattice") return <LatticeSettings {...rest} />;
	if (props.kind === "rings") return <RingsSettings {...rest} />;
	return null;
}
