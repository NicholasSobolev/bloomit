export type CheckIns = Record<string, string>;

export function dateBefore(today: string, days: number) {
  const date = new Date(today);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export function nextStreakMilestone(streak: number) {
  return [1, 3, 7, 14, 21, 30].find(days => days > streak);
}

export function summarizeActivity(today: string, commitDates: string[], checkIns: CheckIns, activeBeforeWindow = false) {
  const dates = new Set([...commitDates, ...Object.keys(checkIns)]);
  if (activeBeforeWindow) dates.add(dateBefore(today, 30));

  const month = today.slice(0, 7);
  const activeDaysThisMonth = [...dates].filter(date => date.startsWith(month) && date <= today).length;
  let activeDays = 0;
  let streak = 0;
  let maxStreak = 0;
  for (let offset = 29; offset >= 0; offset--) {
    if (dates.has(dateBefore(today, offset))) {
      activeDays++;
      streak++;
      maxStreak = Math.max(streak, maxStreak);
    } else if (offset > 0) {
      streak = 0;
    }
  }
  // Yesterday can end a full 30-day streak while today is still open.
  if (streak === 29 && !dates.has(today) && dates.has(dateBefore(today, 30))) {
    streak = maxStreak = 30;
  }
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
