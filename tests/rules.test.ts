import { describe, expect, it } from "vite-plus/test";
import { resolveLinks } from "../src/modules/lore/rules.ts";
import { playerHexView, playerPlaceView } from "../src/modules/map/rules.ts";
import { type Orientation, defaultGrid, distance, fromAxial, hexCenter, mapBounds, neighbors, pixelToHex, toAxial } from "../src/shared/hex.ts";
import { resolveRuleset } from "../src/shared/rulesets.ts";
import { splitSql } from "../src/worker/db.ts";

const BOTH: Orientation[] = ["pointy", "flat"];

describe("hex maths", () => {
	it("goes to axial coordinates and back", () => {
		for (const o of BOTH) for (let col = 0; col < 9; col++) for (let row = 0; row < 9; row++) expect(fromAxial(toAxial(col, row, o).q, toAxial(col, row, o).r, o)).toEqual({ col, row });
	});
	it("gives every hex six neighbours, each one step away and each a neighbour back", () => {
		for (const o of BOTH)
			for (let col = 1; col < 7; col++)
				for (let row = 1; row < 7; row++) {
					const ns = neighbors(col, row, o);
					expect(new Set(ns.map((n) => `${n.col},${n.row}`)).size).toBe(6);
					for (const n of ns) {
						expect(distance({ col, row }, n, o)).toBe(1);
						expect(neighbors(n.col, n.row, o)).toContainEqual({ col, row });
					}
				}
	});
	it("finds the hex under its own centre, and neighbours' centres are equally far", () => {
		for (const o of BOTH) {
			const g = { size: 37, originX: 120.5, originY: 80.25 };
			for (let col = 0; col < 8; col++)
				for (let row = 0; row < 8; row++) {
					const c = hexCenter(col, row, o, g);
					expect(pixelToHex(c.x, c.y, o, g)).toEqual({ col, row });
					expect(pixelToHex(c.x + 9, c.y - 7, o, g)).toEqual({ col, row });
					for (const n of neighbors(col, row, o)) {
						const d = hexCenter(n.col, n.row, o, g);
						expect(Math.hypot(d.x - c.x, d.y - c.y)).toBeCloseTo(Math.sqrt(3) * g.size, 6);
					}
				}
		}
	});
	it("bounds a map so that every hex centre lies inside", () => {
		for (const o of BOTH) {
			const g = defaultGrid(o, 30);
			const b = mapBounds(7, 5, o, g);
			expect(b.x).toBeCloseTo(0, 6);
			expect(b.y).toBeCloseTo(0, 6);
			for (let col = 0; col < 7; col++)
				for (let row = 0; row < 5; row++) {
					const c = hexCenter(col, row, o, g);
					expect(c.x).toBeGreaterThan(b.x);
					expect(c.x).toBeLessThan(b.x + b.w);
					expect(c.y).toBeGreaterThan(b.y);
					expect(c.y).toBeLessThan(b.y + b.h);
				}
		}
	});
});

describe("what a player is told", () => {
	const hex = { col: 2, row: 3, terrain: "forest", name: "Greywood", player_text: "Old trees.", dm_notes: "Ambush here.", has_tile: 1 };
	it("tells nothing of a hidden hex", () => {
		expect(playerHexView({ ...hex, stage: 0 })).toBeNull();
		expect(playerHexView({ ...hex, stage: null })).toBeNull();
	});
	it("tells more at each stage and never the DM's notes", () => {
		expect(playerHexView({ ...hex, stage: 1 })).toEqual({ col: 2, row: 3, stage: 1, name: "Greywood" });
		expect(playerHexView({ ...hex, stage: 2 })).toEqual({ col: 2, row: 3, stage: 2, name: "Greywood", terrain: "forest", tile: true });
		expect(playerHexView({ ...hex, stage: 3 })).toEqual({ col: 2, row: 3, stage: 3, name: "Greywood", terrain: "forest", tile: true, text: "Old trees." });
		for (let stage = 0; stage <= 4; stage++) expect(JSON.stringify(playerHexView({ ...hex, stage }))).not.toContain("Ambush");
	});
	const place = { id: "p", map_id: "m", col: 1, row: 1, x: null, y: null, kind: "site", name: "The Sunken Chapel", icon: "†", summary: "Flooded nave.", rumour_text: "Bells under water.", dm_notes: "Lich.", child_map_id: "kid", art_file_id: "art" };
	it("gives a rumoured place no name, no map and no picture", () => {
		expect(playerPlaceView({ ...place, stage: 0 })).toBeNull();
		const v = playerPlaceView({ ...place, stage: 1 })!;
		expect(v).toEqual({ id: "p", col: 1, row: 1, x: null, y: null, kind: "site", stage: 1, name: "", icon: "?", rumour: "Bells under water." });
		const found = JSON.stringify(playerPlaceView({ ...place, stage: 2 }));
		expect(found).toContain("The Sunken Chapel");
		expect(found).toContain("kid");
		expect(found).not.toContain("Lich");
	});
});

describe("lore links", () => {
	const known = new Map([["the vir", "e1"]]);
	it("links what the reader knows and blanks what they do not", () => {
		expect(resolveLinks("See [[The Vir]] and [[the vir|maggotaurs]].", known, false)).toBe("See [[#e1|The Vir]] and [[#e1|maggotaurs]].");
		expect(resolveLinks("Ask [[The Queen|her majesty]].", known, false)).toBe("Ask [[?]].");
	});
	it("shows the DM a link that goes nowhere", () => {
		expect(resolveLinks("[[The Qeen]]", known, true)).toBe("[[!The Qeen]]");
	});
});

describe("rulesets", () => {
	it("starts from the 2024 skills and tools", () => {
		const r = resolveRuleset("dnd-2024");
		expect(r.skills).toHaveLength(18);
		expect(r.skills.find((s) => s.id === "survival")?.ability).toBe("wis");
		expect(r.tools.some((t) => t.id === "herbalism-kit")).toBe(true);
	});
	it("lets a campaign add, remove and rename", () => {
		const r = resolveRuleset("dnd-2024", {
			addSkills: [{ id: "sandcraft", name: "Sandcraft", ability: "wis" }],
			removeSkills: ["religion"],
			addTools: [{ id: "arcanomechanics-kit", name: "Arcanomechanic's Kit", group: "Other tools" }],
			rename: { arcana: "Lore of the Old Empire" },
		});
		expect(r.skills).toHaveLength(18);
		expect(r.skills.some((s) => s.id === "religion")).toBe(false);
		expect(r.skills.find((s) => s.id === "arcana")?.name).toBe("Lore of the Old Empire");
		expect(r.tools.at(-1)?.id).toBe("arcanomechanics-kit");
		expect(resolveRuleset("dnd-2024").skills.find((s) => s.id === "arcana")?.name).toBe("Arcana");
	});
});

describe("migrations", () => {
	it("splits a file into statements and drops comments", () => {
		expect(splitSql("-- note\nCREATE TABLE a (\n\tx TEXT\n);\n\n-- more\nCREATE INDEX i ON a(x);\n")).toEqual(["CREATE TABLE a (\n\tx TEXT\n)", "CREATE INDEX i ON a(x)"]);
	});
});
