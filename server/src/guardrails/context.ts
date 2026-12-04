import type { AskInput, ResolvedContext, Weekday } from "../types.js";
import type { Knowledge } from "../knowledge/loader.js";

const WEEKDAYS: Record<string, Weekday> = { Mon: "mon", Tue: "tue", Wed: "wed", Thu: "thu", Fri: "fri", Sat: "sat", Sun: "sun" };

export function localParts(iso: string, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(iso)).map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday: WEEKDAYS[parts.weekday], hour: Number(parts.hour) };
}

const daysBetween = (a: string, b: string) => Math.floor((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Facts about who is asking, when, and about what. Deterministic: no model involved. */
export function resolveContext(k: Knowledge, input: AskInput): ResolvedContext {
  const now = input.now ?? process.env.RECON_NOW ?? new Date().toISOString();
  const { date, weekday, hour } = localParts(now, k.org.timezone);

  const handle = (input.user ?? process.env.RECON_USER ?? "").replace(/^@/, "").toLowerCase();
  const person = k.org.people.find((p) => p.handle === handle || p.name.toLowerCase() === handle);

  // On-call weeks start Monday 09:00 local time.
  const effective = weekday === "mon" && hour < 9 ? new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10) : date;
  const shift = [...k.org.oncall].filter((o) => o.week_of <= effective).sort((a, b) => b.week_of.localeCompare(a.week_of))[0];
  const oncall = shift && k.org.people.find((p) => p.handle === shift.primary);

  // Which service is being changed: repo is strongest evidence, then file paths, then the words used.
  let service, service_evidence;
  const text = `${input.question} ${input.action ?? ""}`.toLowerCase();
  for (const s of k.services) {
    if (input.repo && s.repos.some((r) => input.repo!.toLowerCase().endsWith(r.toLowerCase()))) {
      service = s; service_evidence = `repo ${input.repo}`; break;
    }
    const file = input.files_changed?.find((f) => s.aliases.some((a) => f.toLowerCase().includes(a)));
    if (file) { service = s; service_evidence = `changed file ${file}`; break; }
    const word = s.aliases.find((a) => new RegExp(`\\b${a}\\b`).test(text));
    if (word) { service = s; service_evidence = `mentioned "${word}"`; break; }
  }

  return {
    now, local_date: date, weekday_now: weekday, person,
    tenure_days: person ? daysBetween(person.joined, date) : undefined,
    oncall, service, service_evidence,
  };
}
