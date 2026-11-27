export const STACK_SCHEDULE_TIME_ZONE = "Africa/Lusaka";
export const STACK_REMINDER_HOUR = 9;

export type StackContributionFrequency = "daily" | "weekly" | "monthly";

interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  weekday: number;
}

function datePartsAt(date: Date, timeZone: string): ZonedDateParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const weekdays: Record<string, number> = {
    Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
  };
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    weekday: weekdays[values.weekday] ?? 0,
  };
}

function formatDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseDate(date: string): { year: number; month: number; day: number } {
  const [year, month, day] = date.split("-").map(Number);
  return { year, month, day };
}

function addDays(date: string, count: number): string {
  const parsed = parseDate(date);
  const value = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + count));
  return formatDate(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function monthlyOccurrence(year: number, month: number, scheduledDay: number): string {
  return formatDate(year, month, Math.min(scheduledDay, daysInMonth(year, month)));
}

export function isStackScheduleDue(
  now: Date,
  frequency: StackContributionFrequency,
  scheduledDay: number | null,
  timeZone = STACK_SCHEDULE_TIME_ZONE,
): boolean {
  const parts = datePartsAt(now, timeZone);
  if (parts.hour < STACK_REMINDER_HOUR) return false;

  if (frequency === "daily") return true;
  if (scheduledDay == null) return false;
  if (frequency === "weekly") return parts.weekday === scheduledDay;
  return parts.day === Math.min(scheduledDay, daysInMonth(parts.year, parts.month));
}

export function getStackLocalDate(
  now: Date,
  timeZone = STACK_SCHEDULE_TIME_ZONE,
): string {
  const parts = datePartsAt(now, timeZone);
  return formatDate(parts.year, parts.month, parts.day);
}

export function getNextStackContributionDate(
  now: Date,
  frequency: StackContributionFrequency,
  scheduledDay: number | null,
  timeZone = STACK_SCHEDULE_TIME_ZONE,
): string | null {
  const parts = datePartsAt(now, timeZone);
  const today = formatDate(parts.year, parts.month, parts.day);
  const beforeReminderTime = parts.hour < STACK_REMINDER_HOUR;

  if (frequency === "daily") {
    return beforeReminderTime ? today : addDays(today, 1);
  }
  if (scheduledDay == null) return null;

  if (frequency === "weekly") {
    let daysAhead = (scheduledDay - parts.weekday + 7) % 7;
    if (daysAhead === 0 && !beforeReminderTime) daysAhead = 7;
    return addDays(today, daysAhead);
  }

  let candidate = monthlyOccurrence(parts.year, parts.month, scheduledDay);
  if (candidate < today || (candidate === today && !beforeReminderTime)) {
    const nextMonth = parts.month === 12 ? 1 : parts.month + 1;
    const nextYear = parts.month === 12 ? parts.year + 1 : parts.year;
    candidate = monthlyOccurrence(nextYear, nextMonth, scheduledDay);
  }
  return candidate;
}

export function formatStackFrequency(
  frequency: StackContributionFrequency,
  scheduledDay: number | null,
): string {
  if (frequency === "daily") return "Daily";
  if (frequency === "weekly") {
    const weekday = scheduledDay == null
      ? "day not set"
      : new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" })
          .format(new Date(Date.UTC(2024, 0, 7 + scheduledDay)));
    return `Weekly · ${weekday}`;
  }
  return `Monthly · day ${scheduledDay ?? "not set"}`;
}
