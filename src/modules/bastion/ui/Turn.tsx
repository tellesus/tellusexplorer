// A bastion turn: give each facility its order (or have everyone Maintain), send it to
// the server, read what happened, and decide any event that waits on you. The dice are
// the server's.

import { type ReactNode, useState } from "react";
import { api } from "../../../web/api.ts";
import { useCampaign } from "../../../web/pages/Campaign.tsx";
import { ErrorLine, Modal, useAction } from "../../../web/ui.tsx";
import { type Bastion, type BastionView, type OrderOption, type Special, canOrder, defenderCount, eventName, optionsFor, orderCost, orderDays, specName, specSpace } from "../rules.ts";
import { type BastionState, fmt } from "./Builder.tsx";
import { Thumb } from "./Room.tsx";

type Input = Record<string, string | number>;
type Orders = Record<string, { opt: number | ""; input: Input }>;
interface Answer {
	lines: string[];
	bastion: BastionView;
}

/** What an order's boxes hold before anyone touches them. */
function defaults(o: OrderOption): Input {
	const input: Input = {};
	if (o.pick) input.pick = 0;
	for (const a of o.ask ?? []) if (a.choices) input[a.k] = a.choices[0]!;
	return input;
}

export function TurnDialog(props: { st: BastionState; b: Bastion; view: BastionView; onClose: () => void }): ReactNode {
	const { st, b, view } = props;
	const { isDm } = useCampaign();
	const action = useAction();
	const [orders, setOrders] = useState<Orders>({});
	const [days, setDays] = useState("");
	const [results, setResults] = useState<string[] | null>(null);
	const [aid, setAid] = useState(1);

	const able = b.specials.filter((s) => optionsFor(b, s).length > 0);
	const chosen = Object.entries(orders).filter(([, o]) => o.opt !== "");
	const cost = chosen.reduce((n, [id, o]) => {
		const s = b.specials.find((x) => x.id === id);
		const opt = s && optionsFor(b, s)[o.opt as number];
		return n + (s && opt ? orderCost(b, s, opt, o.input) : 0);
	}, 0);
	const tooDear = cost > b.gold && !isDm;

	const send = (path: string, body: Record<string, unknown>): Promise<boolean> =>
		action.run(async () => {
			const r = await api<Answer>("POST", `${st.url}/${path}`, { version: view.version, ...body });
			st.adopt(r.bastion);
			setResults((old) => [...(path === "resolve" ? (old ?? []) : []), ...r.lines]);
			setOrders({});
		});
	const take = (mode: "orders" | "maintain"): Promise<boolean> => send("turn", { mode, orders: mode === "orders" ? Object.fromEntries(chosen) : {}, ...(isDm && days !== "" ? { days: Math.max(0, Math.floor(Number(days))) } : {}) });
	const decide = (choice: string | number): Promise<boolean> => send("resolve", { choice });

	const set = (s: Special, opt: number | ""): void => setOrders((o) => ({ ...o, [s.id]: { opt, input: opt === "" ? {} : defaults(optionsFor(b, s)[opt]!) } }));
	const put = (s: Special, k: string, v: string | number): void => setOrders((o) => ({ ...o, [s.id]: { opt: o[s.id]!.opt, input: { ...o[s.id]!.input, [k]: v } } }));

	const p = b.pending;
	const waiting = view.turnsWaiting;
	const canTake = !p && view.status === "approved" && (waiting > 0 || isDm);
	const title = p ? "An event needs your decision" : results ? `Turn ${b.turn}: what happened` : `Bastion turn ${b.turn + 1}`;

	return (
		<Modal title={title} onClose={props.onClose} wide>
			{results && (
				<ol className="b-results">
					{results.map((l, i) => (
						<li key={i} className={l.startsWith("Event") ? "event" : ""}>
							{l}
						</li>
					))}
					{results.length === 0 && <li className="muted">A quiet turn. Nothing to report.</li>}
				</ol>
			)}

			{p && (
				<div className="b-pending">
					{p.type === "criminal" && (
						<>
							<p>
								Officials arrive with a warrant for one of your hirelings
								{b.specials.find((s) => s.id === p.specId) ? ` at ${specName(b.specials.find((s) => s.id === p.specId)!)}` : ""}. A bribe would make it go away.
							</p>
							<div className="row wrap">
								<button className="primary" disabled={action.busy || (!isDm && b.gold < p.bribe)} onClick={() => void decide("pay")}>
									Pay the {fmt(p.bribe)} GP bribe
								</button>
								<button disabled={action.busy} onClick={() => void decide("refuse")}>
									Let them take the hireling
								</button>
							</div>
						</>
					)}
					{p.type === "opportunity" && (
						<>
							<p>An extraordinary opportunity: host a festival, fund a spellcaster's research, or appease a passing noble. It costs 500 GP and brings another event with it.</p>
							<div className="row wrap">
								<button className="primary" disabled={action.busy || (!isDm && b.gold < 500)} onClick={() => void decide("accept")}>
									Seize it · 500 GP
								</button>
								<button disabled={action.busy} onClick={() => void decide("decline")}>
									Let it pass
								</button>
							</div>
						</>
					)}
					{p.type === "aid" && (
						<>
							<p>A local leader asks for help. One d6 is rolled for each bastion defender you send: 10 or more solves it and earns 1d6 × 100 GP; less halves the reward and costs a defender.</p>
							<div className="row wrap">
								<span className="stepper">
									<button className="small" disabled={aid <= 0} onClick={() => setAid(aid - 1)}>
										−
									</button>
									<b>{Math.min(aid, defenderCount(b))}</b>
									<span className="muted">of {defenderCount(b)} defenders</span>
									<button className="small" disabled={aid >= defenderCount(b)} onClick={() => setAid(aid + 1)}>
										+
									</button>
								</span>
								<button className="primary" disabled={action.busy} onClick={() => void decide(Math.min(aid, defenderCount(b)))}>
									{Math.min(aid, defenderCount(b)) > 0 ? "Send them" : "Send no one"}
								</button>
							</div>
						</>
					)}
					{p.type === "chooseEvent" && (
						<>
							<p>Two events were rolled. Choose which one happens.</p>
							<div className="row wrap">
								{p.rolls.map((r, i) => (
									<button key={i} className="primary" disabled={action.busy} onClick={() => void decide(i)}>
										{r}: {eventName(r)}
									</button>
								))}
							</div>
						</>
					)}
				</div>
			)}

			{!p && !results && (
				<>
					<p className="muted">
						{waiting > 0
							? `${waiting === 1 ? "A bastion turn is" : `${waiting} bastion turns are`} waiting. `
							: "No turn is waiting; as DM you can run one anyway. "}
						Give orders to the facilities that should work this turn, or have the whole bastion Maintain, which rolls for a bastion event.
						{b.turn > 0 && ` ${b.settings.turnDays} days pass.`}
					</p>
					{able.length === 0 && <p className="muted">This bastion has no special facilities to give orders to yet. It can still Maintain.</p>}
					<div className="b-orders">
						{able.map((s) => {
							const busy = canOrder(b, s);
							const mine = orders[s.id];
							const opts = optionsFor(b, s);
							const opt = mine && mine.opt !== "" ? opts[mine.opt] : undefined;
							return (
								<div key={s.id} className={`b-order-row${busy ? " busy" : ""}${opt ? " set" : ""}`}>
									<Thumb art={s.key} space={specSpace(s)} name={specName(s)} />
									<div className="grow">
										<div className="row tight">
											<b className="grow">{specName(s)}</b>
											{busy ? (
												<span className="muted small">{s.order ? `${s.order.order}: ${s.order.name}, ${s.order.daysLeft} days left` : busy}</span>
											) : (
												<select value={mine?.opt ?? ""} onChange={(e) => set(s, e.target.value === "" ? "" : Number(e.target.value))} aria-label={`Order for ${specName(s)}`}>
													<option value="">No order</option>
													{opts.map((o) => (
														<option key={o.i} value={o.i} disabled={!!o.locked}>
															{o.order}: {o.name}
															{o.locked ? ` (${o.locked})` : ""}
														</option>
													))}
												</select>
											)}
										</div>
										{opt && mine && (
											<>
												<p className="small muted">{opt.text}</p>
												<div className="row wrap tight">
													{opt.pick && (
														<select value={String(mine.input.pick ?? 0)} onChange={(e) => put(s, "pick", e.target.value === "custom" ? "custom" : Number(e.target.value))} aria-label="Which">
															{opt.pick.map((x, i) => (
																<option key={i} value={i}>
																	{x.name}
																	{x.size ? ` · ${x.size}` : ""}
																	{x.cost ? ` · ${fmt(x.cost)} GP` : ""}
																	{x.days ? ` · ${x.days} days` : ""}
																</option>
															))}
															{opt.pickCustom && <option value="custom">Something else…</option>}
														</select>
													)}
													{opt.pick && mine.input.pick === "custom" && (
														<>
															<input value={String(mine.input.what ?? "")} onChange={(e) => put(s, "what", e.target.value)} placeholder="Creature" maxLength={120} />
															<select value={String(mine.input.size ?? "Medium")} onChange={(e) => put(s, "size", e.target.value)} aria-label="Size">
																{["Small", "Medium", "Large"].map((z) => (
																	<option key={z}>{z}</option>
																))}
															</select>
															<input type="number" min={0} value={String(mine.input.cost ?? "")} onChange={(e) => put(s, "cost", Number(e.target.value))} placeholder="Cost (GP)" aria-label="Cost in GP" />
														</>
													)}
													{(opt.ask ?? []).map((a) =>
														a.choices ? (
															<select key={a.k} value={String(mine.input[a.k] ?? "")} onChange={(e) => put(s, a.k, e.target.value)} aria-label={a.label}>
																{a.choices.map((ch) => (
																	<option key={ch}>{ch}</option>
																))}
															</select>
														) : a.num ? (
															<label key={a.k} className="b-num">
																<span className="muted small">{a.label}</span>
																<input type="number" min={0} value={String(mine.input[a.k] ?? "")} onChange={(e) => put(s, a.k, Number(e.target.value))} />
															</label>
														) : (
															<input key={a.k} value={String(mine.input[a.k] ?? "")} onChange={(e) => put(s, a.k, e.target.value)} placeholder={a.label} aria-label={a.label} maxLength={120} />
														),
													)}
													<span className="chip quiet">
														{fmt(orderCost(b, s, opt, mine.input))} GP · {orderDays(opt, mine.input)} days
													</span>
												</div>
											</>
										)}
									</div>
								</div>
							);
						})}
					</div>
					{isDm && (
						<label className="row tight small muted">
							Days that pass (DM; blank for the usual {b.turn === 0 ? 0 : b.settings.turnDays})
							<input type="number" min={0} max={365} value={days} onChange={(e) => setDays(e.target.value)} style={{ maxWidth: 90, flex: "none" }} />
						</label>
					)}
				</>
			)}

			<ErrorLine error={action.error} />
			<div className="row b-turn-foot">
				{!p && !results && (
					<>
						<span className={tooDear ? "danger" : "muted"}>
							{chosen.length} order{chosen.length === 1 ? "" : "s"} · {fmt(cost)} of {fmt(b.gold)} GP
						</span>
						<span className="spacer" />
						<button disabled={!canTake || action.busy} onClick={() => void take("maintain")} title="Nobody gets a new order; roll for a bastion event">
							Maintain
						</button>
						<button className="primary" disabled={!canTake || action.busy || chosen.length === 0 || tooDear} onClick={() => void take("orders")}>
							Give the orders
						</button>
					</>
				)}
				{!p && results && (
					<>
						<span className="spacer" />
						{view.turnsWaiting > 0 && (
							<button onClick={() => setResults(null)}>
								Take the next turn ({view.turnsWaiting} waiting)
							</button>
						)}
						<button className="primary" onClick={props.onClose}>
							Back to the bastion
						</button>
					</>
				)}
			</div>
		</Modal>
	);
}
