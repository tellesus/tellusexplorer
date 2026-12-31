// Everything waiting on the DM, in one place: sheet changes to approve, downtime to rule
// on, bastions proposed.

import type { ReactNode } from "react";
import { showBonus } from "../../modules/characters/rules.ts";
import { PendingText, useRuleset } from "../../modules/characters/ui/PartyPage.tsx";
import type { InboxView } from "../../modules/downtime/rules.ts";
import { LogEntry } from "../../modules/downtime/ui/DowntimePage.tsx";
import { api, useLoad } from "../api.ts";
import { Link } from "../router.tsx";
import { Empty, ErrorLine, useAction } from "../ui.tsx";
import { useCampaign } from "./Campaign.tsx";

export function InboxPage(props: { onChanged: () => void }): ReactNode {
	const { base, path } = useCampaign();
	const inbox = useLoad<InboxView>(`${base}/inbox`);
	const rules = useRuleset();
	const action = useAction();
	if (!inbox.data) return inbox.loading ? <p className="muted">Opening the post…</p> : <ErrorLine error={inbox.error?.message ?? "The inbox could not be loaded."} />;
	const nameOf = (id: string): string => rules.skills.find((s) => s.id === id)?.name ?? rules.tools.find((t) => t.id === id)?.name ?? id;
	const reload = async (): Promise<void> => {
		await inbox.reload();
		props.onChanged();
	};
	const review = (id: string, approve: boolean): Promise<boolean> => action.run(async () => (await api("POST", `${base}/characters/${id}/review`, { approve }), await reload()));
	const { sheets, rulings, bastions } = inbox.data;

	return (
		<div className="inbox">
			<h1>Waiting on you</h1>
			{inbox.data.count === 0 && <Empty>Nothing is waiting. Downtime that needs your ruling, changes players ask to make to their sheets and bastions they propose will all turn up here.</Empty>}
			<ErrorLine error={action.error} />

			{rulings.length > 0 && <h2>Downtime to rule on</h2>}
			<div className="log">
				{rulings.map((l) => (
					<LogEntry key={l.id} log={l} nameOf={nameOf} onChanged={reload} />
				))}
			</div>

			{sheets.length > 0 && <h2>Sheet changes to approve</h2>}
			{sheets.map((s) => (
				<div className="card" key={s.characterId}>
					<div className="row wrap">
						<span className="grow">
							<b>{s.name}</b> <span className="muted small">played by {s.ownerName}</span>
						</span>
						<button className="primary small" disabled={action.busy} onClick={() => review(s.characterId, true)}>
							Approve
						</button>
						<button className="small" disabled={action.busy} onClick={() => review(s.characterId, false)}>
							Turn down
						</button>
					</div>
					<p>
						Asks for: <PendingText pending={s.pending} nameOf={nameOf} />
					</p>
					<p className="muted small">
						Now: {s.class ? `${s.class} ${s.level}` : `level ${s.level}`}
						{Object.keys(s.sheet.skills).length > 0 &&
							`; skills: ${Object.entries(s.sheet.skills)
								.map(([id, n]) => `${nameOf(id)} ${showBonus(n)}`)
								.join(", ")}`}
						{Object.keys(s.sheet.tools).length > 0 &&
							`; tools: ${Object.entries(s.sheet.tools)
								.map(([id, n]) => `${nameOf(id)} ${showBonus(n)}`)
								.join(", ")}`}
						.
					</p>
				</div>
			))}

			{bastions.length > 0 && <h2>Bastions proposed</h2>}
			{bastions.map((b) => (
				<div className="card row" key={b.id}>
					<span className="grow">
						<b>{b.name}</b> <span className="muted small">proposed by {b.ownerName}</span>
					</span>
					<Link to={`${path}/bastions/${b.id}`} className="button small">
						Look it over
					</Link>
				</div>
			))}
		</div>
	);
}
