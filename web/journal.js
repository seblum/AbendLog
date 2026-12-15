export const habits = {
  sleepMinutes: {label: "Sleep", icon: "moon"},
  waterBand: {label: "Water", icon: "drop"},
  sport: {label: "Sport", icon: "activity"},
  meat: {label: "Meat", icon: "utensils"},
  alcohol: {label: "Alcohol", icon: "glass"},
};
export const waterLabels = ["≤1 L", ">1 L", ">2 L", ">3 L", ">4 L"];
export const waterRanges = ["0–1 L", "Over 1 to 2 L", "Over 2 to 3 L", "Over 3 to 4 L", "Over 4 L"];

export function dayKey(date = new Date()) {
  const pad = number => String(number).padStart(2, "0");
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-");
}
export const asDate = key => new Date(key + "T12:00:00");
export function offset(day, count) {
  const date = asDate(day);
  date.setDate(date.getDate() + count);
  return dayKey(date);
}
export const shortDate = (key, options = {day: "numeric", month: "short"}) => asDate(key).toLocaleDateString("en-GB", options);
export const fullDate = key => shortDate(key, {weekday: "long", day: "numeric", month: "long", year: "numeric"});
export function duration(minutes) {
  return Math.floor(minutes / 60) + "h " + String(minutes % 60).padStart(2, "0") + "m";
}
export function valueText(habit, value) {
  if (value === undefined) return "No entry";
  if (habit === "sleepMinutes") return duration(value);
  if (habit === "waterBand") return waterRanges[value];
  return value ? "Yes" : "No";
}
export function summary(entries, habit) {
  if (!entries.length) return {number: "—", label: "No entries in this period"};
  if (habit === "sleepMinutes") {
    return {number: duration(Math.round(entries.reduce((sum, e) => sum + e.sleepMinutes, 0) / entries.length)), label: "Average sleep"};
  }
  if (habit === "waterBand") {
    return {number: String(entries.filter(e => e.waterBand >= 2).length), label: "Days above 2 litres"};
  }
  const label = {sport: "Days with sport", meat: "Days with meat", alcohol: "Days with alcohol"}[habit];
  return {number: String(entries.filter(e => e[habit]).length), label};
}

export function sampleEntries(today) {
  const values = new Map();
  const sleep = [445, 420, 470, 395, 440, 455, 405, 430, 480, 415, 450];
  for (let n = 1; n <= 94; n++) {
    if (n % 11 === 0) continue;
    const date = offset(today, -n);
    values.set(date, {date, sleepMinutes: sleep[n % sleep.length], waterBand: [2, 1, 2, 3, 0, 1, 2][n % 7],
      sport: n % 3 === 1, meat: n % 4 === 1, alcohol: n % 9 === 2, version: 1});
  }
  return values;
}
