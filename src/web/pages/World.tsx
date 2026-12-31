// The World tab: what the party could do next, the clocks that are running, and the
// factions it has dealings with.

import type { ReactNode } from "react";
import { Board } from "../../modules/board/ui/Board.tsx";
import { Clocks } from "../../modules/clocks/ui/Clocks.tsx";
import { Factions } from "../../modules/factions/ui/Factions.tsx";
import { Link } from "../router.tsx";
import { useCampaign } from "./Campaign.tsx";

const PARTS = [
	{ id: "next", name: "Where next?" },
	{ id: "factions", name: "Factions" },
	{ id: "clocks", name: "Clocks" },
];

export function WorldPage(props: { part?: string }): ReactNode {
	const { path } = useCampaign();
	const part = PARTS.some((p) => p.id === props.part) ? props.part! : "next";
	return (
		<>
			<div className="row world-head">
				<h1 className="grow">{PARTS.find((p) => p.id === part)!.name}</h1>
				<nav className="subtabs">
					{PARTS.map((p) => (
						<Link key={p.id} to={`${path}/world/${p.id}`} className={p.id === part ? "chip on" : "chip"}>
							{p.name}
						</Link>
					))}
				</nav>
			</div>
			{part === "next" && <Board />}
			{part === "factions" && <Factions />}
			{part === "clocks" && <Clocks />}
		</>
	);
}
