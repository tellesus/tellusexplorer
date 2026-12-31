// The shape of an effect as it arrives from the DM's editors.

import { z } from "zod";
import { type Effect, validDice } from "../shared/effects.ts";

const dice = z
	.string()
	.trim()
	.max(20)
	.refine(validDice, "is not a number or dice (try 3, 2d6 or 1d4+1)");
const id = z.string().min(1).max(40);

export const effectSchema: z.ZodType<Effect> = z.discriminatedUnion("type", [
	z.object({ type: z.literal("gold"), amount: dice }),
	z.object({ type: z.literal("days"), amount: dice }),
	z.object({ type: z.literal("item"), itemId: id, qty: dice }),
	z.object({
		type: z.literal("loot"),
		picks: z.number().int().min(1).max(10),
		rows: z
			.array(z.object({ itemId: id, qty: dice, weight: z.number().int().min(1).max(100) }))
			.min(1)
			.max(30),
	}),
	z.object({ type: z.literal("lore"), stageId: id, secret: z.boolean().default(false) }),
	z.object({ type: z.literal("rumour") }),
	z.object({ type: z.literal("hex"), mapId: id, col: z.number().int().min(0).max(200), row: z.number().int().min(0).max(200), stage: z.number().int().min(1).max(4) }),
	z.object({ type: z.literal("recipe"), recipeId: id }),
	z.object({ type: z.literal("box"), boxId: id }),
	z.object({ type: z.literal("rep"), factionId: id, amount: dice }),
	z.object({ type: z.literal("heat"), amount: dice }),
	z.object({ type: z.literal("contact"), contactId: id }),
	z.object({ type: z.literal("clock"), clockId: id, amount: dice }),
	z.object({ type: z.literal("note"), text: z.string().max(500) }),
]) as z.ZodType<Effect>;

export const effectsSchema = z.array(effectSchema).max(12);
