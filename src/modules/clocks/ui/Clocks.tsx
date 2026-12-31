// Clocks: counters that fill as time passes or as things happen. Players see the ones
// the DM shows; the DM makes, ticks and winds them here.

import { type ReactNode, useState } from "react";
import { api, useLoad } from "../../../web/api.ts";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { Empty, ErrorLine, Field, Modal, useAction } from "../../../web/ui.tsx";
import type { ClockView, ClocksView } from "../rules.ts";

export function ClockFace(props: { size: number; filled: number }): ReactNode {
	return (
		<div className="clock-face" role="img" aria-label={`${props.filled} of ${props.size}`}>
			{Array.from({ length: props.size }, (_, i) => (
				<span key={i} className={i < props.filled ? "seg on" : "seg"} />
			))}
		</div>
	);
}

export function Clocks(): ReactNode {
	const { base, isDm } = useCampaign();
	const clocks = useLoad<ClocksView>(`${base}/clocks`, ["clock.", "calendar."]);
	const act = useAction();
	const [editing, setEditing] = useState<ClockView | "new" | null>(null);
	const list = clocks.data?.clocks ?? [];
	const send = (fn: () => Promise<unknown>): Promise<boolean> =>
		act.run(async () => {
			await fn();
			await clocks.reload();
		});

	return (
		<>
			<div className="row">
				<p className="muted grow">{isDm ? "Counters for whatever is on its way: a rival's plan, a siege, a ritual. One can count the days by itself as you move the calendar on, and only the ones you show are seen by players." : "What is on its way, as far as anyone can tell."}</p>
				{isDm && (
					<button className="primary small" onClick={() => setEditing("new")}>
						Start a clock
					</button>
				)}
			</div>
			<ErrorLine error={act.error ?? clocks.error?.message ?? null} />
			{clocks.data && list.length === 0 && <Empty>{isDm ? "No clocks yet." : "No clocks are running that you know of."}</Empty>}
			<div className="clock-list">
				{list.map((k) => (
					<article key={k.id} className={`card clock${k.filled >= k.size ? " full" : ""}`}>
						<div className="row">
							<h3 className="grow">{k.name}</h3>
							{isDm && !k.visible && <span className="chip secret">Hidden from players</span>}
							{isDm && !!k.everyDays && <span className="chip quiet">Every {k.everyDays === 1 ? "day" : `${k.everyDays} days`}</span>}
							{k.filled >= k.size && <span className="chip live">Run out</span>}
						</div>
						<ClockFace size={k.size} filled={k.filled} />
						{k.note && <p className="small">{k.note}</p>}
						{isDm && k.dmNotes && <p className="dm-note small">{k.dmNotes}</p>}
						{isDm && (
							<div className="row tight">
								<button className="small" disabled={act.busy || k.filled <= 0} onClick={() => void send(() => api("POST", `${base}/clocks/${k.id}/tick`, { by: -1 }))} aria-label="Back one">
									−
								</button>
								<button className="small" disabled={act.busy || k.filled >= k.size} onClick={() => void send(() => api("POST", `${base}/clocks/${k.id}/tick`, { by: 1 }))} aria-label="On one">
									+ Tick
								</button>
								<button className="ghost small" disabled={act.busy || k.filled === 0} onClick={() => void send(() => api("POST", `${base}/clocks/${k.id}/tick`, { reset: true }))}>
									Wind it back
								</button>
								<span className="spacer" />
								<button className="ghost small" onClick={() => setEditing(k)}>
									Edit
								</button>
							</div>
						)}
					</article>
				))}
			</div>
			{editing && (
				<ClockForm
					clock={editing === "new" ? null : editing}
					onClose={() => setEditing(null)}
					onSaved={async () => {
						setEditing(null);
						await clocks.reload();
					}}
				/>
			)}
		</>
	);
}

function ClockForm(props: { clock: ClockView | null; onClose: () => void; onSaved: () => Promise<void> }): ReactNode {
	const { base } = useCampaign();
	const k = props.clock;
	const act = useAction();
	const [name, setName] = useState(k?.name ?? "");
	const [note, setNote] = useState(k?.note ?? "");
	const [dmNotes, setDmNotes] = useState(k?.dmNotes ?? "");
	const [size, setSize] = useState(k?.size ?? 6);
	const [everyDays, setEveryDays] = useState(k?.everyDays ?? 0);
	const [visible, setVisible] = useState(k?.visible ?? false);
	const num = (v: string, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.floor(Number(v) || 0)));
	const save = (): Promise<boolean> =>
		act.run(async () => {
			const body = { name, note, dmNotes, size, everyDays, visible };
			if (k) await api("PATCH", `${base}/clocks/${k.id}`, body);
			else await api("POST", `${base}/clocks`, body);
			await props.onSaved();
		});
	return (
		<Modal title={k ? `Edit ${k.name}` : "Start a clock"} onClose={props.onClose}>
			<Field label="What is it counting?">
				<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus placeholder="The hive breeds, The caravan leaves…" />
			</Field>
			<div className="two">
				<Field label="Segments" hint="How many ticks fill it (2 to 24)">
					<input type="number" min={2} max={24} value={size} onChange={(e) => setSize(num(e.target.value, 2, 24))} />
				</Field>
				<Field label="Ticks by itself every" hint="Days of the calendar. 0: only when you tick it.">
					<input type="number" min={0} max={365} value={everyDays} onChange={(e) => setEveryDays(num(e.target.value, 0, 365))} />
				</Field>
			</div>
			<Field label="What players are told" hint="Shown under the clock, if you show it.">
				<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={400} />
			</Field>
			<Field label="Your notes" hint="What happens when it fills. Only you see this; it is put in your inbox when the time comes.">
				<textarea rows={3} value={dmNotes} onChange={(e) => setDmNotes(e.target.value)} maxLength={2000} />
			</Field>
			<label className="check">
				<input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
				<span>Players can see this clock</span>
			</label>
			<ErrorLine error={act.error} />
			<div className="row">
				{k && (
					<button
						className="ghost small danger"
						disabled={act.busy}
						onClick={() => {
							if (window.confirm(`Remove the clock “${k.name}”?`)) void act.run(async () => (await api("DELETE", `${base}/clocks/${k.id}`), await props.onSaved()));
						}}
					>
						Remove
					</button>
				)}
				<span className="spacer" />
				<button onClick={props.onClose}>Cancel</button>
				<button className="primary" disabled={!name.trim() || act.busy} onClick={() => void save()}>
					{k ? "Save" : "Start it"}
				</button>
			</div>
		</Modal>
	);
}
