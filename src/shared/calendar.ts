// A campaign's calendar is data: its months, the length of its week and its seasons.
// The campaign counts days from 0; these functions turn that count into a date.

export interface Calendar {
	months: Array<{ name: string; days: number }>;
	/** Names of the days of the week. Its length is the length of the week. */
	weekdays: string[];
	/** Each season names the months (counted from 0) it covers. */
	seasons: Array<{ name: string; months: number[] }>;
	/** The year in which day 0 falls. */
	startYear: number;
	/** Written after the year, for example "of the Empire". */
	era: string;
	/** A bastion turn comes round every this many days as the calendar moves on. 0: only when the DM calls one. */
	bastionEvery: number;
}

const SEASONS = ["Spring", "Summer", "Autumn", "Winter"];

/** Twelve months of thirty days and a seven-day week, named plainly so a DM can rename them. */
export const DEFAULT_CALENDAR: Calendar = {
	months: SEASONS.flatMap((s) => ["Early", "Mid", "Late"].map((part) => ({ name: `${part} ${s}`, days: 30 }))),
	weekdays: ["Firstday", "Seconday", "Thirday", "Fourthday", "Fifthday", "Sixthday", "Restday"],
	seasons: SEASONS.map((name, i) => ({ name, months: [i * 3, i * 3 + 1, i * 3 + 2] })),
	startYear: 1,
	era: "",
	bastionEvery: 7,
};

/** What is stored, made safe to use: anything missing or odd falls back to the default. */
export function reviveCalendar(raw: unknown): Calendar {
	const c = (raw && typeof raw === "object" ? raw : {}) as Partial<Calendar>;
	const months = Array.isArray(c.months) ? c.months.filter((m) => m && typeof m.name === "string" && Number.isInteger(m.days) && m.days > 0) : [];
	if (months.length === 0) return { ...DEFAULT_CALENDAR, ...(Number.isInteger(c.bastionEvery) ? { bastionEvery: c.bastionEvery! } : {}) };
	return {
		months,
		weekdays: Array.isArray(c.weekdays) ? c.weekdays.filter((d) => typeof d === "string") : [],
		seasons: Array.isArray(c.seasons) ? c.seasons.filter((s) => s && typeof s.name === "string" && Array.isArray(s.months)) : [],
		startYear: Number.isInteger(c.startYear) ? c.startYear! : 1,
		era: typeof c.era === "string" ? c.era : "",
		bastionEvery: Number.isInteger(c.bastionEvery) && c.bastionEvery! >= 0 ? c.bastionEvery! : 7,
	};
}

export const yearLength = (cal: Calendar): number => cal.months.reduce((n, m) => n + m.days, 0);

export interface CalendarDate {
	year: number;
	/** Counted from 0. */
	month: number;
	monthName: string;
	/** Day of the month, counted from 1. */
	day: number;
	weekday: string;
	season: string;
}

export function dateOf(cal: Calendar, day: number): CalendarDate {
	const len = yearLength(cal);
	const d = Math.max(0, Math.floor(day));
	let left = d % len;
	let month = 0;
	while (left >= cal.months[month]!.days) {
		left -= cal.months[month]!.days;
		month++;
	}
	return {
		year: cal.startYear + Math.floor(d / len),
		month,
		monthName: cal.months[month]!.name,
		day: left + 1,
		weekday: cal.weekdays.length ? cal.weekdays[d % cal.weekdays.length]! : "",
		season: cal.seasons.find((s) => s.months.includes(month))?.name ?? "",
	};
}

/** "Thirday, 14 Mid Spring, year 3" */
export function formatDate(cal: Calendar, day: number): string {
	const d = dateOf(cal, day);
	return `${d.weekday ? `${d.weekday}, ` : ""}${d.day} ${d.monthName}, year ${d.year}${cal.era ? ` ${cal.era}` : ""}`;
}

/** How many bastion turns come round when the calendar moves from one day to another. */
export function bastionTurnsBetween(cal: Calendar, from: number, to: number): number {
	if (cal.bastionEvery <= 0 || to <= from) return 0;
	return Math.floor(to / cal.bastionEvery) - Math.floor(from / cal.bastionEvery);
}
