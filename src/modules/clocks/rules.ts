// What the browser is sent about clocks.

export interface ClockView {
	id: string;
	name: string;
	/** What the players are told it counts. */
	note: string;
	size: number;
	filled: number;
	/** DM only from here down. */
	visible?: boolean;
	everyDays?: number;
	dmNotes?: string;
	/** Full, and the DM has not dealt with it yet. */
	waiting?: boolean;
}
export interface ClocksView {
	clocks: ClockView[];
}
