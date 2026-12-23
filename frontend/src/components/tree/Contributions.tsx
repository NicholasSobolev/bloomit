import { useState, type ReactNode } from "react";
import type { CommitDay } from "../../hooks/useCommitData";
import { contributionLevel, dateBefore } from "../../utils/activity";

interface ContributionsProps {
  today: string;
  activeDates: ReadonlySet<string>;
  daily?: Record<string, number>;
  commitDays: CommitDay[];
  partial: boolean;
  calendarAvailable: boolean;
  /** Shows only a vertical strip of the last 7 days, for the collapsed sidebar. */
  compact: boolean;
  /** Extra stats for the 30-day view. */
  children: ReactNode;
}

const weekday = (date: string) =>
  new Date(date).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" });

export default function Contributions({ today, activeDates, daily, commitDays, partial, calendarAvailable, compact, children }: ContributionsProps) {
  const [selected, setPeriod] = useState<7 | 30>(7);
  const period = compact ? 7 : selected;
  const days = Array.from({ length: period }, (_, index) => {
    const date = dateBefore(today, period - 1 - index);
    const count = daily ? daily[date] ?? 0 : commitDays.find(day => day.date === date)?.count ?? 0;
    const active = activeDates.has(date);
    const more = partial && !daily;
    const description = daily ? `${count} ${count === 1 ? "contribution" : "contributions"}`
      : more ? "Partial commit data" : `${count} ${count === 1 ? "commit" : "commits"}`;
    const fullDate = new Date(date).toLocaleDateString(undefined, {
      weekday: "short", month: "short", day: "numeric", timeZone: "UTC",
    });
    return {
      date,
      count,
      active,
      level: active ? contributionLevel(count) : 0,
      label: count ? `${count}${more ? "+" : ""}` : active ? "✓" : calendarAvailable ? "·" : "?",
      title: `${fullDate}${date === today ? " (today)" : ""} · ${description}${active ? ", active" : ""}`,
    };
  });
  // Without GitHub's calendar counts, active days are the only complete total.
  const total = daily ? days.reduce((sum, day) => sum + day.count, 0) : days.filter(day => day.active).length;
  const unit = daily ? "contribution" : "active day";

  return (
    <section className="week" aria-label="Contributions">
      {!compact && <div className="week-header">
        <h2>{!daily && !calendarAvailable ? "Activity unavailable" : <>
          <strong>{total.toLocaleString()}</strong> {total === 1 ? unit : `${unit}s`}
        </>}</h2>
        <div className="segments" role="group" aria-label="Period">
          {([7, 30] as const).map(length => (
            <button key={length} aria-pressed={period === length} onClick={() => setPeriod(length)}>{length} days</button>
          ))}
        </div>
      </div>}
      {period === 30 && (
        <div className="weekdays" aria-hidden="true">
          {days.slice(0, 7).map(({ date }) => <span key={date}>{weekday(date)}</span>)}
        </div>
      )}
      <ol className={period === 30 ? "month" : undefined}>
        {days.map(({ date, level, label, title }) => (
          <li key={date} title={title}>
            <span className="sr-only">{title}</span>
            {period === 7 && !compact && <span aria-hidden="true">{weekday(date)}</span>}
            <span aria-hidden="true" className="day" data-level={level} data-today={date === today || undefined}>{label}</span>
          </li>
        ))}
      </ol>
      {period === 30 && children}
    </section>
  );
}
