export type CheckIns = Record<string, string>;

export function dateBefore(today: string, days: number) {
  const date = new Date(today);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export function nextStreakMilestone(streak: number) {
  return [1, 3, 7, 14, 21, 30, 60, 90, 100, 180, 270, 365].find(days => days > streak)
    ?? (Math.floor(streak / 365) + 1) * 365;
}

/** Shade for an active day, from 1 to 4. Fixed steps keep a shade's meaning the same in every period. */
export function contributionLevel(count: number) {
  return count >= 20 ? 4 : count >= 10 ? 3 : count >= 4 ? 2 : 1;
}

export function summarizeActivity(today: string, contributionDates: string[], checkIns: CheckIns) {
  const dates = new Set([...contributionDates, ...Object.keys(checkIns)]);

  const month = today.slice(0, 7);
  const activeDaysThisMonth = [...dates].filter(date => date.startsWith(month) && date <= today).length;
  const windowStart = dateBefore(today, 29);
  let activeDays = 0;
  let streak = 0;
  let maxStreak = 0;
  let previous: string | undefined;
  for (const date of [...dates].sort()) {
    if (date > today) break;
    if (date >= windowStart) activeDays++;
    streak = previous && previous === dateBefore(date, 1) ? streak + 1 : 1;
    maxStreak = Math.max(maxStreak, streak);
    previous = date;
  }
  if (previous && previous < dateBefore(today, 1)) streak = 0;
  return { activeDays, activeDaysThisMonth, streak, maxStreak, dates };
}

export function readCheckIns(key: string): CheckIns {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (!saved || typeof saved !== "object") return {};
    const entries: CheckIns = {};
    for (const [date, note] of Object.entries(saved)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && typeof note === "string") entries[date] = note;
    }
    return entries;
  } catch {
    return {};
  }
}
