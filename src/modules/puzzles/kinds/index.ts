// The kinds of puzzle a layer can be. A new kind is one file here, one screen in
// ../ui/kinds.tsx, and a line in each list.

import type { Kind } from "./kind.ts";
import { lattice } from "./lattice.ts";
import { riddle } from "./riddle.ts";
import { rings } from "./rings.ts";
import { sequence } from "./sequence.ts";

export const KINDS: Record<string, Kind> = { riddle, sequence, lattice, rings };
export const KIND_LIST: Kind[] = [riddle, sequence, lattice, rings];
