export type SkyPhase = "night" | "dawn" | "day" | "dusk";

// Gradient stops from the top of the sky down to the horizon.
export const SKY_STOPS: Record<SkyPhase, [number, string][]> = {
  night: [[0, "#45599424"], [1, "#45599400"]],
  dawn: [[0, "#5a6cb04d"], [0.55, "#c77fa04d"], [1, "#ffb27a73"]],
  day: [[0, "#74baca24"], [1, "#74baca00"]],
  dusk: [[0, "#5b3f9666"], [0.55, "#b5488066"], [1, "#ff8a4c80"]],
};

// Approximate local sunrise and sunset, in clock hours, from the date alone.
// Assumes a mid-latitude (about 40 degrees) so no location is needed.
export function sunTimes(date: Date) {
  const year = date.getFullYear();
  const january = new Date(year, 0, 1).getTimezoneOffset();
  const july = new Date(year, 6, 1).getTimezoneOffset();
  // Offsets shrink during daylight saving, so DST in January means the southern hemisphere.
  const southern = january < july;
  const dst = date.getTimezoneOffset() < Math.max(january, july);

  const day = (Date.UTC(year, date.getMonth(), date.getDate()) - Date.UTC(year, 0, 0)) / 86400000;
  // Day length swings about 3 hours either side of 12, peaking at the June solstice (day 172).
  const swing = 3 * Math.cos((2 * Math.PI * (day - 172)) / 365);
  const halfDay = (12 + (southern ? -swing : swing)) / 2;
  const noon = dst ? 13 : 12;
  return { sunrise: noon - halfDay, sunset: noon + halfDay };
}

export function skyPhase(date: Date): SkyPhase {
  const { sunrise, sunset } = sunTimes(date);
  const hour = date.getHours() + date.getMinutes() / 60;
  if (hour < sunrise - 0.75 || hour >= sunset + 0.75) return "night";
  if (hour < sunrise + 1) return "dawn";
  if (hour >= sunset - 1) return "dusk";
  return "day";
}
