// The Table tab: who is in the campaign, the session clock, invitations and settings.

import { type ReactNode, useState } from "react";
import { type DiscordSettings, NEWS_GROUPS } from "../../shared/discord.ts";
import { type NamedRule, type RulesetOverrides, resolveRuleset } from "../../shared/rulesets.ts";
import type { Invite, Role } from "../../shared/types.ts";
import { api, useLoad } from "../api.ts";
import { ErrorLine, Field, useAction, when } from "../ui.tsx";
import { useCampaign } from "./Campaign.tsx";
import { BackupButtons, CopyDialog, DeleteDialog } from "./Transfer.tsx";

const ROLE_NAMES: Record<Role, string> = { owner: "DM (owner)", dm: "DM", player: "Player", spectator: "Spectator" };

function SessionCard(): ReactNode {
	const { campaign, base, isDm, reload } = useCampaign();
	const [title, setTitle] = useState("");
	const [recap, setRecap] = useState("");
	const act = useAction();
	const cur = campaign.currentSession;
	const last = campaign.sessions.find((s) => s.endedAt !== null);
	return (
		<section className="card">
			<h2>Session</h2>
			{cur ? (
				<p>
					<strong>
						Session {cur.number}
						{cur.title && `: ${cur.title}`}
					</strong>{" "}
					is in play.
				</p>
			) : (
				<p className="muted">{last ? `No session is open. The last was session ${last.number}, on ${when(last.startedAt)}.` : "No session has been played yet."}</p>
			)}
			{isDm && !cur && (
				<>
					<p className="muted small">Open a session when you sit down to play. Everything you reveal or hand out while it is open is grouped under it in the timeline.</p>
					<div className="row">
						<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="A title, if you like" maxLength={120} />
						<button
							className="primary"
							disabled={act.busy}
							onClick={() =>
								void act.run(async () => {
									await api("POST", `${base}/sessions/start`, { title });
									setTitle("");
									await reload();
								})
							}
						>
							Open session {(campaign.sessions[0]?.number ?? 0) + 1}
						</button>
					</div>
				</>
			)}
			{isDm && cur && (
				<>
					<Field label="Recap" hint="A few lines for the journal. Everyone can read it. Leave empty for none.">
						<textarea rows={4} value={recap} onChange={(e) => setRecap(e.target.value)} />
					</Field>
					<button
						disabled={act.busy}
						onClick={() =>
							void act.run(async () => {
								await api("POST", `${base}/sessions/end`, { recap });
								setRecap("");
								await reload();
							})
						}
					>
						End the session
					</button>
				</>
			)}
			<ErrorLine error={act.error} />
		</section>
	);
}

function Members(): ReactNode {
	const { campaign, base, isDm, user, reload } = useCampaign();
	const act = useAction();
	const owner = campaign.realRole === "owner";
	const change = (uid: string, body: unknown): void =>
		void act.run(async () => {
			await api("PATCH", `${base}/members/${uid}`, body);
			await reload();
		});
	return (
		<section className="card">
			<h2>At the table</h2>
			<ul className="people">
				{campaign.members.map((m) => {
					const me = m.userId === user.id;
					const canSetRole = isDm && m.role !== "owner" && (owner || m.role !== "dm");
					return (
						<li key={m.userId}>
							{m.avatarUrl ? <img src={m.avatarUrl} alt="" className="avatar" /> : <span className="avatar blank">{m.name.slice(0, 1).toUpperCase()}</span>}
							<span className="grow">
								{m.name}
								{me && <span className="muted"> (you)</span>}
							</span>
							{canSetRole ? (
								<select value={m.role} onChange={(e) => change(m.userId, { role: e.target.value })} aria-label={`Role of ${m.name}`}>
									<option value="player">Player</option>
									<option value="spectator">Spectator</option>
									{owner && <option value="dm">DM</option>}
								</select>
							) : (
								<span className="chip">{ROLE_NAMES[m.role]}</span>
							)}
							{me && (
								<button
									className="ghost small"
									onClick={() => {
										const name = window.prompt("The name the table sees:", m.name);
										if (name?.trim()) change(m.userId, { displayName: name.trim() });
									}}
								>
									Rename
								</button>
							)}
							{canSetRole && !me && (
								<button
									className="ghost small danger"
									onClick={() => {
										if (window.confirm(`Remove ${m.name} from the campaign?`))
											void act.run(async () => {
												await api("DELETE", `${base}/members/${m.userId}`);
												await reload();
											});
									}}
								>
									Remove
								</button>
							)}
						</li>
					);
				})}
			</ul>
			<ErrorLine error={act.error} />
		</section>
	);
}

function Invites(): ReactNode {
	const { campaign, base } = useCampaign();
	const list = useLoad<{ invites: Invite[] }>(`${base}/invites`);
	const [role, setRole] = useState("player");
	const [copied, setCopied] = useState<string | null>(null);
	const act = useAction();
	const linkOf = (code: string): string => `${window.location.origin}/invite/${code}`;
	return (
		<section className="card">
			<h2>Invitations</h2>
			<p className="muted">Make a link and paste it in Discord. Whoever opens it signs in and joins. A link lasts two weeks.</p>
			<div className="row">
				<select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Invite as">
					<option value="player">As a player</option>
					<option value="spectator">As a spectator (read only)</option>
					{campaign.realRole === "owner" && <option value="dm">As another DM</option>}
				</select>
				<button
					className="primary"
					disabled={act.busy}
					onClick={() =>
						void act.run(async () => {
							await api("POST", `${base}/invites`, { role });
							await list.reload();
						})
					}
				>
					Make a link
				</button>
			</div>
			<ul className="invites">
				{list.data?.invites.map((i) => (
					<li key={i.code}>
						<code className="grow">{linkOf(i.code)}</code>
						<span className="chip">{ROLE_NAMES[i.role]}</span>
						<span className="muted small">
							used {i.uses}
							{i.expiresAt ? `, until ${when(i.expiresAt)}` : ""}
						</span>
						<button
							className="small"
							onClick={async () => {
								await navigator.clipboard.writeText(linkOf(i.code));
								setCopied(i.code);
							}}
						>
							{copied === i.code ? "Copied" : "Copy"}
						</button>
						<button
							className="ghost small danger"
							onClick={() =>
								void act.run(async () => {
									await api("DELETE", `${base}/invites/${i.code}`);
									await list.reload();
								})
							}
						>
							Cancel
						</button>
					</li>
				))}
			</ul>
			<ErrorLine error={act.error} />
		</section>
	);
}

const slug = (s: string): string =>
	s
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");

/** One list of the ruleset (skills or tools) with a way to take things out and put things in. */
function RuleList<T extends NamedRule>(props: { title: string; items: T[]; added: T[]; onRemove: (id: string) => void; onAdd: (name: string) => void; addLabel: string }): ReactNode {
	const [name, setName] = useState("");
	return (
		<div>
			<h3>{props.title}</h3>
			<div className="chips">
				{props.items.map((s) => (
					<span key={s.id} className={props.added.some((a) => a.id === s.id) ? "chip added" : "chip"}>
						{s.name}
						<button className="chip-x" title={`Take out ${s.name}`} onClick={() => props.onRemove(s.id)}>
							×
						</button>
					</span>
				))}
			</div>
			<div className="row">
				<input value={name} onChange={(e) => setName(e.target.value)} placeholder={props.addLabel} maxLength={60} />
				<button
					disabled={!slug(name)}
					onClick={() => {
						props.onAdd(name.trim());
						setName("");
					}}
				>
					Add
				</button>
			</div>
		</div>
	);
}

function Settings(): ReactNode {
	const { campaign, base, reload } = useCampaign();
	const [name, setName] = useState(campaign.name);
	const [tagline, setTagline] = useState(campaign.tagline);
	const [ov, setOv] = useState<RulesetOverrides>((campaign.rulesetOverrides as RulesetOverrides) ?? {});
	const act = useAction();
	const [saved, setSaved] = useState(false);
	const [dialog, setDialog] = useState<null | "copy" | "delete">(null);
	const rules = resolveRuleset(campaign.ruleset, ov);
	const change = (next: RulesetOverrides): void => {
		setOv(next);
		setSaved(false);
	};
	const remove = (kind: "Skills" | "Tools", id: string): void => {
		const addKey = `add${kind}` as "addSkills" | "addTools";
		const removeKey = `remove${kind}` as "removeSkills" | "removeTools";
		const added = (ov[addKey] ?? []) as NamedRule[];
		// Something the campaign added is simply dropped; something from the base rules is marked as removed.
		if (added.some((a) => a.id === id)) change({ ...ov, [addKey]: added.filter((a) => a.id !== id) });
		else change({ ...ov, [removeKey]: [...(ov[removeKey] ?? []), id] });
	};
	return (
		<section className="card">
			<h2>Campaign settings</h2>
			<Field label="Name">
				<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
			</Field>
			<Field label="One line about it">
				<input value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={200} />
			</Field>
			<h3>Rules</h3>
			<p className="muted">
				This campaign starts from the <strong>{rules.name}</strong>. Take out what your table does not use and add your own. Character sheets, downtime and crafting roll against these lists.
			</p>
			<RuleList
				title={`Skills (${rules.skills.length})`}
				items={rules.skills}
				added={ov.addSkills ?? []}
				onRemove={(id) => remove("Skills", id)}
				onAdd={(n) => change({ ...ov, addSkills: [...(ov.addSkills ?? []), { id: slug(n), name: n, ability: "" }], removeSkills: (ov.removeSkills ?? []).filter((x) => x !== slug(n)) })}
				addLabel="A skill of your own"
			/>
			<RuleList
				title={`Tools (${rules.tools.length})`}
				items={rules.tools}
				added={ov.addTools ?? []}
				onRemove={(id) => remove("Tools", id)}
				onAdd={(n) => change({ ...ov, addTools: [...(ov.addTools ?? []), { id: slug(n), name: n, group: "House tools" }], removeTools: (ov.removeTools ?? []).filter((x) => x !== slug(n)) })}
				addLabel="A tool of your own"
			/>
			{((ov.removeSkills?.length ?? 0) > 0 || (ov.removeTools?.length ?? 0) > 0) && (
				<p>
					<button className="ghost small" onClick={() => change({ ...ov, removeSkills: [], removeTools: [] })}>
						Put back everything taken out
					</button>
				</p>
			)}
			<Field label="House rules and special cases" hint="In your own words. Players can read this.">
				<textarea rows={5} value={ov.houseRules ?? ""} onChange={(e) => change({ ...ov, houseRules: e.target.value })} />
			</Field>
			<div className="row">
				<button
					className="primary"
					disabled={act.busy || !name.trim()}
					onClick={() =>
						void act.run(async () => {
							await api("PATCH", base, { name, tagline, rulesetOverrides: ov });
							await reload();
							setSaved(true);
						})
					}
				>
					Save settings
				</button>
				{saved && <span className="muted">Saved.</span>}
			</div>
			<ErrorLine error={act.error} />
			<h3>Keeping and moving this campaign</h3>
			<div className="row wrap">
				<BackupButtons base={base} name={campaign.name} />
				<span className="spacer" />
				<button onClick={() => setDialog("copy")}>Make a copy…</button>
				{campaign.realRole === "owner" && (
					<button className="ghost danger" onClick={() => setDialog("delete")}>
						Delete this campaign…
					</button>
				)}
			</div>
			{dialog === "copy" && <CopyDialog base={base} name={campaign.name} onClose={() => setDialog(null)} />}
			{dialog === "delete" && <DeleteDialog base={base} name={campaign.name} onClose={() => setDialog(null)} />}
		</section>
	);
}

function DiscordCard(): ReactNode {
	const { base } = useCampaign();
	const s = useLoad<DiscordSettings>(`${base}/discord`);
	const act = useAction();
	const [webhook, setWebhook] = useState("");
	const [said, setSaid] = useState("");
	const d = s.data;
	const send = (fn: () => Promise<string>): Promise<boolean> =>
		act.run(async () => {
			setSaid("");
			const note = await fn();
			await s.reload();
			setSaid(note);
		});
	if (!d) return null;
	return (
		<section className="card">
			<h2>Discord</h2>
			<p className="muted">
				Post the party's news to a channel as it happens: where they travelled, what they found, what the library gave up. Only what every player is told is posted, never anything meant for you or for one player alone.
			</p>
			{d.set ? (
				<>
					<p>
						<span className="chip live">Connected</span> <span className="muted small">webhook {d.webhookId}</span>
					</p>
					<div className="field">
						<span className="field-label">What to post</span>
						{NEWS_GROUPS.map((g) => (
							<label className="check" key={g.id}>
								<input
									type="checkbox"
									checked={!d.quiet.includes(g.id)}
									disabled={act.busy}
									onChange={(e) =>
										void send(async () => {
											await api("PUT", `${base}/discord`, { quiet: e.target.checked ? d.quiet.filter((q) => q !== g.id) : [...d.quiet, g.id] });
											return "";
										})
									}
								/>
								<span>{g.name}</span>
							</label>
						))}
					</div>
					<div className="row">
						<button
							disabled={act.busy}
							onClick={() =>
								void send(async () => {
									await api("POST", `${base}/discord/test`, {});
									return "Sent. Look in the channel.";
								})
							}
						>
							Send a test message
						</button>
						<button
							className="ghost danger"
							disabled={act.busy}
							onClick={() => {
								if (window.confirm("Stop posting to this Discord channel?"))
									void send(async () => {
										await api("PUT", `${base}/discord`, { webhook: null, quiet: d.quiet });
										return "Disconnected.";
									});
							}}
						>
							Disconnect
						</button>
						{said && <span className="muted">{said}</span>}
					</div>
				</>
			) : (
				<>
					<Field label="Webhook address" hint="In Discord: the channel's settings, Integrations, Webhooks, New Webhook, Copy Webhook URL. Anyone holding this address can post to that channel, so it is kept on the server and never shown again.">
						<input value={webhook} onChange={(e) => setWebhook(e.target.value)} placeholder="https://discord.com/api/webhooks/…" autoComplete="off" spellCheck={false} />
					</Field>
					<div className="row">
						<button
							className="primary"
							disabled={act.busy || !webhook.trim()}
							onClick={() =>
								void send(async () => {
									await api("PUT", `${base}/discord`, { webhook: webhook.trim(), quiet: d.quiet });
									setWebhook("");
									return "Connected. Send a test message to check it.";
								})
							}
						>
							Connect
						</button>
						{said && <span className="muted">{said}</span>}
					</div>
				</>
			)}
			<ErrorLine error={act.error} />
		</section>
	);
}

export function TablePage(): ReactNode {
	const { campaign, isDm } = useCampaign();
	const ov = (campaign.rulesetOverrides as RulesetOverrides) ?? {};
	return (
		<>
			<h1>{campaign.name}</h1>
			{campaign.tagline && <p className="muted lead">{campaign.tagline}</p>}
			<SessionCard />
			<Members />
			{isDm && <Invites />}
			{isDm && <Settings />}
			{isDm && <DiscordCard />}
			{!isDm && ov.houseRules?.trim() && (
				<section className="card">
					<h2>House rules</h2>
					<p className="pre">{ov.houseRules}</p>
				</section>
			)}
		</>
	);
}
