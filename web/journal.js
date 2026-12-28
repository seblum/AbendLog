export const habits = {
  sleepMinutes: {label: "Sleep", icon: "moon"},
  waterBand: {label: "Water", icon: "drop"},
  coffeeCups: {label: "Coffee", icon: "cup"},
  sport: {label: "Sport", icon: "activity"},
  meat: {label: "Meat", icon: "utensils"},
  sweets: {label: "Sweets", icon: "candy"},
  alcohol: {label: "Alcohol", icon: "glass"},
  memes: {label: "Memes", icon: "meme"},
  adult: {label: "Adult", icon: "private"},
  fluoride: {label: "Fluoride", icon: "toothbrush", sundays: true}, // Weekly elmex gelée.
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
export const isDue = (habit, day) => !habits[habit].sundays || asDate(day).getDay() === 0;
export const fullDate = key => shortDate(key, {weekday: "long", day: "numeric", month: "long", year: "numeric"});
function duration(minutes) {
  return Math.floor(minutes / 60) + "h " + String(minutes % 60).padStart(2, "0") + "m";
}
const cups = count => count + (count === 1 ? " cup" : " cups");
export function valueText(habit, value) {
  if (value === undefined) return "No entry";
  if (habit === "sleepMinutes") return duration(value);
  if (habit === "waterBand") return waterRanges[value];
  if (habit === "coffeeCups") return cups(value);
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
  if (habit === "coffeeCups") {
    const average = entries.reduce((sum, e) => sum + e.coffeeCups, 0) / entries.length;
    return {number: String(Math.round(average * 10) / 10), label: "Average cups per day"};
  }
  const label = {sport: "Days with sport", meat: "Days with meat", sweets: "Days with sweets", memes: "Days with memes", adult: "Days with adult content", fluoride: "Sundays with fluoride", alcohol: "Days with alcohol"}[habit];
  return {number: String(entries.filter(e => e[habit]).length), label};
}

// How good a value is, from 0 (good, green) to 4 (bad, red). Adjust the limits here.
const steps = (value, limits) => limits.filter(limit => value > limit).length;
const ratings = {
  // Hours away from 7 to 9 hours of sleep.
  sleepMinutes: value => steps(Math.max(420 - value, value - 540, 0), [0, 30, 60, 120]),
  waterBand: value => [4, 3, 1, 0, 0][value],
  coffeeCups: value => steps(value, [1, 2, 3, 4]),
  sport: value => value ? 0 : 4,
  meat: value => value ? 4 : 0,
  sweets: value => value ? 4 : 0,
  alcohol: value => value ? 4 : 0,
  memes: value => value ? 4 : 0,
  adult: value => value ? 4 : 0,
  fluoride: value => value ? 0 : 4,
};
export const rating = (habit, value) => value === undefined ? null : ratings[habit](value);
