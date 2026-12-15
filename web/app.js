import {entriesRequest, forgetCloudSession, initialize, signIn, signOut} from "./auth.js";
import {mountChart, unmountChart} from "./chart.js";
import {icon} from "./icons.js";
import {dayKey, duration, fullDate, habits, offset, sampleEntries, shortDate, summary, valueText, waterLabels, waterRanges} from "./journal.js";

const root = document.getElementById("app");
const brand = '<span class="brand"><img src="/assets/icon.svg" width="36" height="36" alt="">Abend<span>Log</span></span>';
const escape = text => String(text ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
let auth = {};
let demo;
let view = "checkin";
let day = dayKey();
let entries = [];
let habit = "sleepMinutes";
let period = 30;
let pending = 0;
let isLoading = false;
let loadError = "";
let message = "";
let dirty = false;
let saving = false;

function header(signedIn) {
  const nav = signedIn ? `<nav aria-label="Journal">
    ${[["checkin", "journal", "Check-in"], ["trends", "chart", "Trends"]].map(([id, symbol, label]) =>
      `<button class="nav-tab ${view === id ? "active" : ""}" data-view="${id}" ${view === id ? 'aria-current="page"' : ""}>${icon(symbol)}${label}</button>`).join("")}</nav>` : "";
  const account = demo ? '<button class="quiet" data-action="exit-sample">Exit sample ' + icon("exit") + '</button>' :
    signedIn ? '<div class="account"><span class="avatar">S</span><span>seblum</span><button class="icon-btn" data-action="logout" aria-label="Sign out" title="Sign out">' + icon("exit") + '</button></div>' :
    '<div class="private-label">' + icon("lock") + (auth.mode === "local" ? "Local journal" : "Private journal") + '</div>';
  return `<header class="topbar"><div class="top-inner">${brand}${nav}${account}</div></header>`;
}

function renderLogin(notice = "") {
  unmountChart();
  const local = auth.mode === "local";
  const setup = local && auth.needsSetup;
  root.innerHTML = `${header(false)}<main id="main" class="auth-shell">
    <section class="auth-art">
      <div class="art-date">${icon("calendar")}${escape(fullDate(dayKey()))}</div>
      <div class="art-copy"><h1>Your evening<br><em>journal.</em></h1>
      <p>Sleep, water, sport, meat and alcohol.<br>One check-in each evening.</p>
      <button class="art-link" data-action="sample">Explore the sample journal ${icon("arrow")}</button></div>
    </section>
    <section class="auth-panel"><div class="auth-content">
      <div class="tile auth-tile">${icon("journal")}</div>
      <h2>${setup ? "Create your journal" : "Open your journal"}</h2>
      <p class="muted">${setup ? "Set a password for your personal journal on this computer." : local ? "Sign in to record your evening or revisit a past entry." : "Continue to your private AbendLog sign-in."}</p>
      <form id="auth-form">
        ${local ? `<label class="form-label" for="username">Username</label><input id="username" value="seblum" autocomplete="username" readonly>
          <label class="form-label" for="password">${setup ? "Create a password" : "Password"}</label>
          <div class="password-wrap"><input id="password" name="password" type="password" autocomplete="${setup ? "new-password" : "current-password"}" minlength="${setup ? 12 : 1}" maxlength="256" required ${setup ? 'aria-describedby="password-hint"' : ""}>
          <button type="button" class="icon-btn" data-action="show-password" aria-label="Show password" aria-pressed="false">${icon("eye")}</button></div>
          ${setup ? '<small id="password-hint">Use at least 12 characters.</small>' : ""}` : ""}
        <p id="auth-error" class="feedback" aria-live="polite">${escape(notice || auth.notice)}</p>
        <button class="primary" type="submit">${setup ? "Create local journal" : "Sign in"}${icon("arrow")}</button>
      </form>
    </div></section>
  </main>`;
}

function dateControls() {
  const delta = view === "trends" ? period : 1;
  return `<div class="date-tools">
    <button class="date-arrow" data-delta="${-delta}" aria-label="Previous ${delta === 1 ? "day" : "period"}">${icon("left")}</button>
    <label class="date-picker">${icon("calendar")}<span>${shortDate(day, {day: "numeric", month: "short", year: "numeric"})}</span>
    <input type="date" id="day" aria-label="${view === "trends" ? "Period ending" : "Entry date"}" value="${day}" max="${dayKey()}"></label>
    <button class="date-arrow" data-delta="${delta}" aria-label="Next ${delta === 1 ? "day" : "period"}" ${day >= dayKey() ? "disabled" : ""}>${icon("right")}</button>
    ${day !== dayKey() ? '<button class="today-btn" data-action="today">Today</button>' : ""}
  </div>`;
}

function segments(name, options, selected, title) {
  return `<fieldset class="segments"><legend class="sr-only">${title}</legend>${options.map(([value, label, description]) =>
    `<label title="${escape(description || label)}"><input type="radio" name="${name}" value="${value}" ${String(selected) === String(value) ? "checked" : ""} required><span>${escape(label)}</span></label>`).join("")}</fieldset>`;
}
function field(key, helper, control) {
  return `<div class="entry-row"><div class="field-intro"><span class="tile">${icon(habits[key].icon)}</span><div><h3>${habits[key].label}</h3><small>${helper}</small></div></div>${control}</div>`;
}
function entryForm() {
  const entry = entries.find(e => e.date === day);
  const sleep = entry?.sleepMinutes;
  const boolOptions = [[false, "No"], [true, "Yes"]];
  const status = entry ? "Saved" : "New entry";
  return `<section class="card entry-card"><div class="card-head"><h2>Daily entry</h2><span id="entry-state" class="entry-state ${entry ? "saved" : ""}">${entry ? icon("check") : ""}${status}</span></div>
    <form id="entry" data-version="${entry?.version || 0}">
    ${field("sleepMinutes", "Last night's sleep", `<div class="sleep-inputs">
      <label><input aria-label="Hours of sleep" name="hours" type="number" inputmode="numeric" min="0" max="24" step="1" required placeholder="0" value="${sleep === undefined ? "" : Math.floor(sleep / 60)}"><span>h</span></label>
      <label><input aria-label="Minutes of sleep" name="minutes" type="number" inputmode="numeric" min="0" max="59" step="1" placeholder="00" value="${sleep === undefined ? "" : String(sleep % 60).padStart(2, "0")}"><span>min</span></label></div>`)}
    ${field("waterBand", "Highest threshold you passed", segments("waterBand", waterLabels.map((s, i) => [i, s, waterRanges[i]]), entry?.waterBand, "Water intake"))}
    ${field("sport", "Did you exercise?", segments("sport", boolOptions, entry?.sport, "Did you exercise?"))}
    ${field("meat", "Did you eat meat?", segments("meat", boolOptions, entry?.meat, "Did you eat meat?"))}
    ${field("alcohol", "Did you drink alcohol?", segments("alcohol", boolOptions, entry?.alcohol, "Did you drink alcohol?"))}
    <div class="form-footer"><div id="save-message" class="feedback" role="status">${escape(message)}</div>
      <button class="primary" type="submit">${icon("check")}${entry ? "Save changes" : "Save entry"}</button></div>
    </form></section>`;
}

function overview() {
  const week = entries.filter(e => e.date >= offset(day, -6));
  const stat = summary(week, "sleepMinutes");
  return `<aside class="side-stack"><section class="card overview-card"><div class="side-title"><h2>Sleep this week</h2><span class="tile mini">${icon("moon")}</span></div>
    <div class="stat">${stat.number}</div><span class="stat-label">${week.length ? "Average per logged night" : "Save an entry to start your graph"}</span>
    <canvas id="chart" class="mini-chart" aria-hidden="true"></canvas>
    <button class="text-btn" data-view="trends">View all trends ${icon("arrow")}</button></section>
    <section class="card history-card"><h2>Recent entries</h2>
    ${entries.length ? `<ul class="recent">${entries.slice(-4).reverse().map(e => `<li><button data-day="${e.date}"><span class="date-stamp"><b>${e.date.slice(-2)}</b>${shortDate(e.date, {month: "short"})}</span>
      <span><strong>${shortDate(e.date, {weekday: "long"})}</strong><small>${duration(e.sleepMinutes)} sleep · ${escape(waterLabels[e.waterBand])} water</small></span>${icon("right")}</button></li>`).join("")}</ul>` :
    '<p class="muted empty-copy">Your saved check-ins for this period will appear here.</p>'}</section></aside>`;
}

function trends() {
  const range = entries.filter(e => e.date >= offset(day, 1 - period));
  const stat = summary(range, habit);
  const first = offset(day, 1 - period);
  return `<section class="card trends-card"><div class="card-head"><h2>Habit history</h2><label class="period-label"><span class="sr-only">Chart range</span><select id="period">
    ${[7, 30, 90, 365].map(p => `<option value="${p}" ${p === period ? "selected" : ""}>${p} days</option>`).join("")}</select></label></div>
    <div class="habit-tabs" aria-label="Charted habit">${Object.entries(habits).map(([id, h]) =>
      `<button aria-pressed="${habit === id}" data-habit="${id}">${icon(h.icon)}${h.label}</button>`).join("")}</div>
    <div class="chart-heading"><div><div class="stat">${escape(stat.number)}</div><span class="stat-label">${escape(stat.label)}</span></div>
      <div class="range-note">${shortDate(first, {day: "numeric", month: "short", year: "numeric"})} – ${shortDate(day, {day: "numeric", month: "short", year: "numeric"})}<small>${range.length} of ${period} days logged</small></div></div>
    <canvas id="chart" class="full-chart" tabindex="0" role="img" aria-label="${habits[habit].label} over ${period} days. Use left and right arrow keys to inspect dates. Daily values are also in the table below."></canvas>
    <div class="chart-foot"><small>Gaps are unlogged dates.</small><output id="chart-value" aria-live="polite"></output></div>
    ${range.length ? `<details class="values"><summary>View daily values</summary><table><thead><tr><th>Date</th><th>${habits[habit].label}</th></tr></thead><tbody>
      ${[...range].reverse().map(e => `<tr><td><button class="table-link" data-day="${e.date}">${escape(shortDate(e.date, {day: "numeric", month: "short", year: "numeric"}))}</button></td><td>${escape(valueText(habit, e[habit]))}</td></tr>`).join("")}
    </tbody></table></details>` : '<p class="empty-copy">Save a check-in or choose an earlier period to see your history.</p>'}
  </section>`;
}

function renderJournal() {
  unmountChart();
  const trend = view === "trends";
  const title = trend ? "Your habit trends" : "Evening check-in";
  root.innerHTML = `${header(true)}<main id="main" class="journal-shell">
    ${demo ? '<div class="sample-note"><strong>Sample journal</strong><span>Try an entry or explore the graphs. Changes reset on reload.</span></div>' : ""}
    <section class="hero"><div class="hero-inner"><h1>${title}</h1>
      <p>${trend ? "Period ending " + shortDate(day, {weekday: "long", day: "numeric", month: "long"}) : shortDate(day, {weekday: "long", day: "numeric", month: "long"})}</p></div>
      ${dateControls()}</section>
    ${isLoading ? '<div class="card status-card" role="status">Opening your entries…</div>' :
      loadError ? `<div class="card status-card" role="alert">${escape(loadError)} <button class="text-btn" data-action="reload">Try again</button></div>` :
      trend ? trends() : `<div class="journal-grid">${entryForm()}${overview()}</div>`}
  </main>`;
  mountChart(document.getElementById("chart"), entries, day, trend ? period : 7, trend ? habit : "sleepMinutes", !trend);
}

async function loadJournal() {
  const ticket = ++pending;
  const from = offset(day, -364);
  isLoading = !demo;
  loadError = "";
  message = "";
  dirty = false;
  if (isLoading) renderJournal();
  try {
    const data = demo ? [...demo.values()].filter(e => e.date >= from && e.date <= day).sort((a, b) => a.date.localeCompare(b.date)) :
      (await entriesRequest("/entries?" + new URLSearchParams({from, to: day}))).entries;
    if (ticket !== pending) return;
    entries = data;
  } catch (error) {
    if (ticket !== pending) return;
    if (error.status === 401) return expiredSession();
    entries = [];
    loadError = error.message || "Your entries could not be loaded.";
  }
  isLoading = false;
  renderJournal();
}

function expiredSession() {
  ++pending;
  dirty = false;
  entries = [];
  forgetCloudSession();
  auth = {...auth, username: null, needsSetup: false};
  renderLogin("Your session has ended. Sign in to open your journal.");
}

function canLeave() {
  return !dirty || window.confirm("Discard your unsaved changes for " + shortDate(day) + "?");
}

async function selectDay(next, nextView = view) {
  if (saving || !next || !/^\d{4}-\d{2}-\d{2}$/.test(next) || next > dayKey()) {
    const picker = document.getElementById("day");
    if (picker) picker.value = day;
    return;
  }
  if (!canLeave()) {
    const picker = document.getElementById("day");
    if (picker) picker.value = day;
    return;
  }
  day = next;
  view = nextView;
  await loadJournal();
}

function sampleStart() {
  demo = sampleEntries(dayKey());
  view = "checkin";
  day = dayKey();
  history.replaceState(null, "", "/?sample=1");
  return loadJournal();
}

function setFeedback(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

root.addEventListener("click", async event => {
  const button = event.target.closest("button");
  if (!button || saving) return;
  const {action, delta, day: target, habit: metric, view: page} = button.dataset;
  if (page && page !== view && canLeave()) {
    dirty = false;
    message = "";
    view = page;
    renderJournal();
  } else if (metric) {
    habit = metric;
    renderJournal();
    root.querySelector('[data-habit="' + metric + '"]').focus({preventScroll: true});
  } else if (delta) {
    const next = offset(day, Number(delta));
    await selectDay(next > dayKey() ? dayKey() : next);
  } else if (target) {
    await selectDay(target, "checkin");
  } else if (action === "today") {
    await selectDay(dayKey());
  } else if (action === "sample") {
    await sampleStart();
  } else if (action === "exit-sample" && canLeave()) {
    demo = undefined;
    dirty = false;
    view = "checkin";
    period = 30;
    habit = "sleepMinutes";
    day = dayKey();
    entries = [];
    message = "";
    history.replaceState(null, "", "/");
    await boot();
  } else if (action === "logout" && canLeave()) {
    try {
      await signOut(auth.mode);
      if (auth.mode === "local") {
        ++pending;
        dirty = false;
        entries = [];
        view = "checkin";
        auth = {...auth, username: null, needsSetup: false};
        renderLogin();
      }
    } catch (error) { window.alert(error.message); }
  } else if (action === "reload" && canLeave()) {
    await loadJournal();
  } else if (action === "restart") {
    await boot();
  } else if (action === "show-password") {
    const input = document.getElementById("password");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.setAttribute("aria-label", show ? "Hide password" : "Show password");
    button.setAttribute("aria-pressed", String(show));
  }
});

root.addEventListener("change", event => {
  if (event.target.id === "day") selectDay(event.target.value);
  if (event.target.id === "period") {
    period = Number(event.target.value);
    renderJournal();
    document.getElementById("period").focus({preventScroll: true});
  }
});

root.addEventListener("input", event => {
  if (!event.target.closest("#entry")) return;
  dirty = true;
  const form = document.getElementById("entry");
  form.elements.hours.setCustomValidity("");
  document.getElementById("entry-state").className = "entry-state";
  setFeedback("entry-state", "Unsaved");
  setFeedback("save-message", "");
});

root.addEventListener("submit", async event => {
  event.preventDefault();
  if (saving) return;
  const form = event.target;
  if (form.id === "auth-form") {
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    setFeedback("auth-error", "");
    try {
      const user = await signIn(auth, form.elements.password?.value);
      if (user) {
        auth = {...auth, ...user, needsSetup: false};
        view = "checkin";
        day = dayKey();
        await loadJournal();
      }
    } catch (error) {
      setFeedback("auth-error", error.message);
    } finally { submit.disabled = false; }
    return;
  }
  if (form.id !== "entry") return;
  const fields = new FormData(form);
  const sleepMinutes = Number(fields.get("hours")) * 60 + Number(fields.get("minutes"));
  if (sleepMinutes > 1440) {
    form.elements.hours.setCustomValidity("Sleep can total at most 24 hours.");
    form.reportValidity();
    return;
  }
  const entry = {sleepMinutes, waterBand: Number(fields.get("waterBand")), version: Number(form.dataset.version)};
  for (const id of ["sport", "meat", "alcohol"]) entry[id] = fields.get(id) === "true";
  saving = true;
  form.inert = true;
  setFeedback("save-message", "Saving…");
  try {
    const saved = demo ? {...entry, date: day, version: entry.version + 1} : await entriesRequest("/entries/" + day, entry);
    demo?.set(day, saved);
    entries = entries.filter(e => e.date !== day).concat(saved).sort((a, b) => a.date.localeCompare(b.date));
    dirty = false;
    message = (demo ? "Sample entry saved for " : "Entry saved for ") + shortDate(day) + ".";
    renderJournal();
  } catch (error) {
    if (error.status === 401) return expiredSession();
    setFeedback("save-message", error.message);
    if (error.status === 409) {
      const reload = document.createElement("button");
      reload.textContent = "Reload entry";
      reload.type = "button";
      reload.className = "text-btn";
      reload.dataset.action = "reload";
      document.getElementById("save-message").append(" ", reload);
    }
  } finally {
    form.inert = false;
    saving = false;
  }
});

window.addEventListener("beforeunload", event => {
  if (dirty) { event.preventDefault(); event.returnValue = ""; }
});

async function boot() {
  try {
    auth = await initialize();
    if (new URLSearchParams(location.search).has("sample")) return await sampleStart();
    if (auth.username) return await loadJournal();
    renderLogin();
  } catch (error) {
    root.innerHTML = `<main id="main" class="loading"><h1>AbendLog</h1><p>${escape(error.message)}</p><button class="primary" data-action="restart">Try again</button></main>`;
  }
}
boot();
