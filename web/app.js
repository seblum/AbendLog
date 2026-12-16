import {choosePassword, entriesRequest, forgetCloudSession, initialize, resetPassword, sendResetCode, signIn, signOut} from "./auth.js";
import {mountChart, unmountChart} from "./chart.js";
import {icon} from "./icons.js";
import {dayKey, fullDate, habits, offset, rating, shortDate, summary, valueText, waterLabels, waterRanges} from "./journal.js";

const root = document.getElementById("app");
const brand = '<span class="brand"><img src="/assets/icon.svg" width="36" height="36" alt="">Abend<span>Log</span></span>';
const escape = text => String(text ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
let auth = {};
let stage = "login";
let challenge;
let view = "checkin";
let day = dayKey();
let entries; // Every saved entry, oldest first. Undefined until the first load.
let loadedAt = 0;
let habit = "sleepMinutes";
let period = 30;
let pending = 0;
let loadError = "";
let message = "";
let dirty = false;
let saving = false;
let editing = null; // On a saved day: null, the one habit being changed, or "all".

function header() {
  const nav = `<nav aria-label="Journal">
    ${[["checkin", "journal", "Check-in"], ["trends", "chart", "Trends"], ["entries", "table", "Entries"]].map(([id, symbol, label]) =>
      `<button class="nav-tab ${view === id ? "active" : ""}" data-view="${id}" ${view === id ? 'aria-current="page"' : ""}>${icon(symbol)}${label}</button>`).join("")}</nav>`;
  return `<header class="topbar"><div class="top-inner">${brand}${nav}
    <details class="account"><summary aria-label="Settings for ${escape(auth.username)}"><span class="avatar">${escape(auth.username[0].toUpperCase())}</span><span>${escape(auth.username)}</span>${icon("down")}</summary>
      <div class="account-menu"><fieldset class="segments"><legend>Appearance</legend>${[["light", "Light"], ["dark", "Dark"], ["auto", "Auto"]].map(([id, label]) =>
        `<label><input type="radio" name="theme" value="${id}" ${window.abendlogTheme.choice() === id ? "checked" : ""}><span>${label}</span></label>`).join("")}</fieldset>
        <small>Auto follows your device.</small>
        <button class="menu-item" data-action="logout">${icon("exit")}Sign out</button></div></details></div></header>`;
}

const stages = {
  login: {title: "Sign in", submit: "Sign in", busy: "Signing in…"},
  setup: {title: "Create your journal", submit: "Create journal", busy: "Saving…", text: "Choose a password of at least 12 characters for your journal on this computer."},
  password: {title: "Choose a password", submit: "Save password", busy: "Saving…"},
  forgot: {title: "Reset password", submit: "Send reset code", busy: "Sending…", text: "Enter your username to receive a reset code at your verified email address."},
  reset: {title: "Reset password", submit: "Save password", busy: "Saving…"},
};

function renderLogin(next = "login", notice = "", username = "") {
  unmountChart();
  stage = next === "login" && auth.needsSetup ? "setup" : next;
  if (stage !== "password") challenge = undefined;
  const fresh = stage !== "login" && stage !== "forgot";
  const name = stage === "setup" ? "seblum" : username;
  const text = stages[stage].text || (fresh ? "Choose at least 12 characters, with an uppercase letter, lowercase letter and number." : "");
  root.innerHTML = `<main id="main" class="login-page"><section class="login-card" aria-label="${stages[stage].title}">
    <h1 class="login-title">${brand}</h1>
    ${notice ? `<p class="login-notice" role="status">${escape(notice)}</p>` : ""}
    ${text ? `<p class="login-text">${text}</p>` : ""}
    <form id="auth-form">
      ${stage === "password" ? "" : `<label>Username<input name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Username" value="${escape(name)}" ${stage === "setup" ? "readonly" : ""} required></label>`}
      ${stage === "reset" ? '<label>Verification code<input name="code" autocomplete="one-time-code" inputmode="numeric" required></label>' : ""}
      ${stage === "forgot" ? "" : `<label>${fresh ? "New password" : "Password"}<input name="password" type="password" autocomplete="${fresh ? "new-password" : "current-password"}" placeholder="Password" ${fresh ? 'minlength="12"' : ""} maxlength="256" required></label>`}
      <p id="auth-error" class="login-error" role="alert"></p>
      <button class="primary" type="submit"><span>${stages[stage].submit}</span>${icon("arrow")}</button>
    </form>
    ${auth.mode === "local" ? "" : stage === "login" ? '<button class="login-switch" data-action="forgot">Forgot your password?</button>' : '<button class="login-switch" data-action="back">Back to sign in</button>'}
  </section></main>`;
}

async function submitLogin(form) {
  const {username: userField, password: passwordField, code} = form.elements;
  const username = userField?.value.trim();
  const password = passwordField?.value;
  if (stage === "forgot") {
    await sendResetCode(username);
    return renderLogin("reset", "If this account can recover its password, a code is on its way to its verified email.", username);
  }
  if (stage === "reset") {
    await resetPassword(username, code.value.trim(), password);
    return renderLogin("login", "Your password is updated. You can sign in now.", username);
  }
  const result = stage === "password" ? await choosePassword(challenge, password) : await signIn(auth, username, password);
  if (result.challenge) {
    challenge = result.challenge;
    return renderLogin("password");
  }
  auth = {...auth, username: result.username, needsSetup: false};
  view = "checkin";
  day = dayKey();
  await loadJournal();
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
    `<label title="${escape(description || label)}"><input type="radio" name="${name}" value="${value}" ${String(selected) === String(value) ? "checked" : ""}><span>${escape(label)}</span></label>`).join("")}</fieldset>`;
}
function stepper(name, value, unit, title) {
  return `<div class="stepper"><button type="button" data-step="-1" aria-label="One ${unit} less">−</button>
    <input name="${name}" type="number" inputmode="numeric" min="0" max="30" step="1" ${value === undefined ? "" : "required"} placeholder="0" aria-label="${title}" value="${value ?? ""}">
    <button type="button" data-step="1" aria-label="One ${unit} more">+</button><span>${unit}s</span></div>`;
}
function field(key, helper, control) {
  return `<div class="entry-row"><div class="field-intro"><span class="tile">${icon(habits[key].icon)}</span><div><h3>${habits[key].label}</h3><small>${helper}</small></div></div>${control}</div>`;
}
const yesNo = [[false, "No"], [true, "Yes"]];
const controls = {
  sleepMinutes: ["Last night's sleep", sleep => `<div class="sleep-inputs">
    <label><input aria-label="Hours of sleep" name="hours" type="number" inputmode="numeric" min="0" max="24" step="1" ${sleep === undefined ? "" : "required"} placeholder="0" value="${sleep === undefined ? "" : Math.floor(sleep / 60)}"><span>h</span></label>
    <label><input aria-label="Minutes of sleep" name="minutes" type="number" inputmode="numeric" min="0" max="59" step="1" placeholder="00" value="${sleep === undefined ? "" : String(sleep % 60).padStart(2, "0")}"><span>min</span></label></div>`],
  waterBand: ["Highest threshold you passed", band => segments("waterBand", waterLabels.map((s, i) => [i, s, waterRanges[i]]), band, "Water intake")],
  coffeeCups: ["Cups you drank today", count => stepper("coffeeCups", count, "cup", "Cups of coffee")],
  sport: ["Did you exercise?", value => segments("sport", yesNo, value, "Did you exercise?")],
  meat: ["Did you eat meat?", value => segments("meat", yesNo, value, "Did you eat meat?")],
  sweets: ["Did you eat sweets?", value => segments("sweets", yesNo, value, "Did you eat sweets?")],
  alcohol: ["Did you drink alcohol?", value => segments("alcohol", yesNo, value, "Did you drink alcohol?")],
};

function entryCard() {
  const entry = entries.find(e => e.date === day);
  const ids = Object.keys(habits);
  const logged = entry ? ids.filter(id => entry[id] !== undefined).length : 0;
  const complete = logged === ids.length;
  const shown = !entry || editing === "all" ? ids : ids.filter(id => id === editing);
  const status = complete ? icon("check") + "Saved" : entry ? `${logged} of ${ids.length} saved` : "New entry";
  const all = editing === "all";
  return `<section class="card entry-card ${complete ? "saved" : ""}"><div class="card-head"><h2>Daily entry</h2><span id="entry-state" class="entry-state ${complete ? "saved" : entry ? "partial" : ""}">${status}</span>
      ${entry ? `<button class="fold" data-action="edit-all" aria-expanded="${all}">${all ? "Close" : "Edit all"}${icon("down")}</button>` : ""}</div>
    ${entry && !all ? `<div class="points">${ids.map(id =>
      `<button class="point ${entry[id] === undefined ? "missing" : ""}" data-point="${id}" aria-expanded="${editing === id}">${icon(habits[id].icon)}<span>${habits[id].label}</span><strong>${entry[id] === undefined ? "Add" : escape(id === "waterBand" ? waterLabels[entry[id]] : valueText(id, entry[id]))}</strong></button>`).join("")}</div>` : ""}
    ${shown.length ? `<form id="entry">${shown.map(id => field(id, controls[id][0], controls[id][1](entry?.[id]))).join("")}
      <div class="form-footer"><div id="save-message" class="feedback" role="status"></div>
        <button class="primary" type="submit">${icon("check")}${entry ? "Save changes" : "Save entry"}</button></div></form>` :
      `<p class="feedback saved-note" role="status">${escape(message || "Tap a value to change it.")}</p>`}
  </section>`;
}

// Reads the filled-in habits from the form. Empty ones are left out.
function readForm(form) {
  const fields = new FormData(form);
  const found = {};
  if (fields.get("hours") || fields.get("minutes")) found.sleepMinutes = Number(fields.get("hours")) * 60 + Number(fields.get("minutes"));
  for (const id of ["waterBand", "coffeeCups"]) if (fields.get(id)) found[id] = Number(fields.get(id));
  for (const id of ["sport", "meat", "sweets", "alcohol"]) if (fields.has(id)) found[id] = fields.get(id) === "true";
  return found;
}

function trends() {
  const range = entries.filter(e => e.date >= offset(day, 1 - period) && e.date <= day && e[habit] !== undefined);
  const stat = summary(range, habit);
  const first = offset(day, 1 - period);
  return `<section class="card trends-card"><div class="card-head"><h2>Habit history</h2><label class="period-label"><span class="sr-only">Chart range</span><select id="period">
    ${[7, 30, 90, 365].map(p => `<option value="${p}" ${p === period ? "selected" : ""}>${p} days</option>`).join("")}</select></label></div>
    <div class="habit-tabs" aria-label="Charted habit">${Object.entries(habits).map(([id, h]) =>
      `<button aria-pressed="${habit === id}" data-habit="${id}">${icon(h.icon)}${h.label}</button>`).join("")}</div>
    <div class="chart-heading"><div><div class="stat">${escape(stat.number)}</div><span class="stat-label">${escape(stat.label)}</span></div>
      <div class="range-note">${shortDate(first, {day: "numeric", month: "short", year: "numeric"})} – ${shortDate(day, {day: "numeric", month: "short", year: "numeric"})}<small>${range.length} of ${period} days logged</small></div></div>
    <canvas id="chart" class="full-chart" tabindex="0" role="img" aria-label="${habits[habit].label} over ${period} days. Use left and right arrow keys to inspect dates. Daily values are also in the Entries tab."></canvas>
    <div class="chart-foot"><small>Gaps are unlogged dates.</small><output id="chart-value" aria-live="polite"></output></div>
    ${range.length ? "" : '<p class="empty-copy">Save a check-in or choose an earlier period to see your history.</p>'}
  </section>`;
}

function entriesTable() {
  if (!entries.length) return '<section class="card table-card"><p class="empty-copy">Your saved check-ins will appear here.</p></section>';
  const columns = Object.entries(habits);
  let month = "";
  const rows = [...entries].reverse().map(e => {
    const heading = e.date.slice(0, 7) === month ? "" :
      `<tr class="month"><th colspan="${columns.length + 1}" scope="colgroup">${shortDate(e.date, {month: "long", year: "numeric"})}</th></tr>`;
    month = e.date.slice(0, 7);
    return `${heading}<tr><th scope="row"><button class="table-link" data-day="${e.date}" aria-label="Edit ${fullDate(e.date)}">${shortDate(e.date, {weekday: "short", day: "numeric"})}</button></th>
      ${columns.map(([id]) => {
        const text = e[id] === undefined ? "–" : id === "waterBand" ? waterLabels[e[id]] : id === "coffeeCups" ? String(e[id]) : valueText(id, e[id]);
        return `<td class="rate-${rating(id, e[id]) ?? "none"}"><button data-day="${e.date}" data-point="${id}" aria-label="${habits[id].label} on ${fullDate(e.date)}: ${escape(text)}. Change">${escape(text)}</button></td>`;
      }).join("")}</tr>`;
  }).join("");
  return `<section class="card table-card"><div class="card-head"><h2>Daily values</h2>
      <div class="rate-key"><span>Good</span>${[0, 1, 2, 3, 4].map(n => `<i class="rate-${n}"></i>`).join("")}<span>Bad</span></div></div>
    <table class="entries-table"><thead><tr><th scope="col">Day</th>${columns.map(([, h]) => `<th scope="col">${icon(h.icon)}<span>${h.label}</span></th>`).join("")}</tr></thead>
    <tbody>${rows}</tbody></table></section>`;
}

function renderJournal() {
  unmountChart();
  const trend = view === "trends";
  const table = view === "entries";
  const title = table ? "All entries" : trend ? "Your habit trends" : "Evening check-in";
  const subtitle = !table ? (trend ? "Period ending " : "") + shortDate(day, {weekday: "long", day: "numeric", month: "long"}) :
    entries?.length ? `${entries.length} ${entries.length === 1 ? "day" : "days"} logged since ${shortDate(entries[0].date, {day: "numeric", month: "long", year: "numeric"})}` : "Every saved check-in";
  root.innerHTML = `${header()}<main id="main" class="journal-shell">
    <section class="hero"><div class="hero-inner"><h1>${title}</h1>
      <p>${subtitle}</p></div>
      ${table ? "" : dateControls()}</section>
    ${loadError ? `<div class="card status-card" role="alert">${escape(loadError)} <button class="text-btn" data-action="reload">Try again</button></div>` :
      !entries ? '<div class="card status-card" role="status">Opening your entries…</div>' :
      table ? entriesTable() : trend ? trends() : entryCard()}
  </main>`;
  mountChart(document.getElementById("chart"), entries || [], day, period, habit);
}

// The API returns up to 366 days at a time. Go back until a year has no entries.
async function fetchEntries(onFirstYear) {
  let found = [];
  for (let to = dayKey(); ; to = offset(to, -366)) {
    const year = (await entriesRequest("/entries?" + new URLSearchParams({from: offset(to, -365), to}))).entries;
    if (!year.length) return found;
    found = year.concat(found);
    if (found.length === year.length) onFirstYear?.(found);
  }
}

async function loadJournal() {
  const ticket = ++pending;
  entries = undefined;
  loadError = "";
  message = "";
  dirty = false;
  renderJournal();
  try {
    // Show the latest year right away. Older ones follow.
    const found = await fetchEntries(year => {
      if (ticket !== pending) return;
      entries = year;
      renderJournal();
    });
    if (ticket !== pending) return;
    loadedAt = Date.now();
    if (entries?.length === found.length) return;
    entries = found;
    if (!dirty) renderJournal();
  } catch (error) {
    if (ticket !== pending) return;
    if (error.status === 401) return expiredSession();
    entries = undefined;
    loadError = error.message || "Your entries could not be loaded.";
    renderJournal();
  }
}

// Picks up changes from your other devices without getting in the way.
async function refreshEntries() {
  if (!entries || dirty || saving || Date.now() - loadedAt < 60000) return;
  const ticket = ++pending;
  loadedAt = Date.now();
  try {
    const found = await fetchEntries();
    if (ticket !== pending || dirty || saving || JSON.stringify(found) === JSON.stringify(entries)) return;
    entries = found;
    renderJournal();
  } catch (error) {
    // Keep showing the saved copy. The next refresh or save reports lasting problems.
    if (ticket === pending && error.status === 401 && !dirty) expiredSession();
  }
}

function expiredSession() {
  ++pending;
  dirty = false;
  entries = undefined;
  forgetCloudSession();
  auth = {...auth, username: null, needsSetup: false};
  renderLogin("login", "Your session has ended. Sign in to open your journal.");
}

function canLeave() {
  return !dirty || window.confirm("Discard your unsaved changes for " + shortDate(day) + "?");
}

function selectDay(next, nextView = view, edit = null) {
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
  editing = edit;
  dirty = false;
  message = "";
  renderJournal();
  refreshEntries();
}

function setFeedback(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

root.addEventListener("click", async event => {
  const button = event.target.closest("button");
  if (!button || saving) return;
  const {action, delta, day: target, habit: metric, step, point, view: page} = button.dataset;
  if (step) {
    const input = button.parentElement.querySelector("input");
    input.value = Math.min(30, Math.max(0, Number(input.value) + Number(step)));
    input.dispatchEvent(new Event("input", {bubbles: true}));
  } else if (page && page !== view && canLeave()) {
    dirty = false;
    message = "";
    editing = null;
    view = page;
    renderJournal();
    refreshEntries();
  } else if (metric) {
    habit = metric;
    renderJournal();
    root.querySelector('[data-habit="' + metric + '"]').focus({preventScroll: true});
  } else if (delta) {
    const next = offset(day, Number(delta));
    selectDay(next > dayKey() ? dayKey() : next);
  } else if (target) {
    selectDay(target, "checkin", point || "all");
  } else if (point || action === "edit-all") {
    if (!canLeave()) return;
    const next = point || "all";
    dirty = false;
    message = "";
    editing = editing === next ? null : next;
    renderJournal();
    root.querySelector(point ? `[data-point="${point}"]` : '[data-action="edit-all"]').focus({preventScroll: true});
  } else if (action === "today") {
    selectDay(dayKey());
  } else if (action === "logout" && canLeave()) {
    try {
      await signOut(auth.mode);
      ++pending;
      dirty = false;
      entries = undefined;
      view = "checkin";
      auth = {...auth, username: null, needsSetup: false};
      renderLogin();
    } catch (error) { window.alert(error.message); }
  } else if (action === "reload" && canLeave()) {
    await loadJournal();
  } else if (action === "restart") {
    await boot();
  } else if (action === "forgot" || action === "back") {
    const username = root.querySelector('[name="username"]')?.value.trim();
    renderLogin(action === "forgot" ? "forgot" : "login", "", username);
  }
});

root.addEventListener("change", event => {
  if (event.target.name === "theme") window.abendlogTheme.choose(event.target.value);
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
  form.elements.hours?.setCustomValidity("");
  document.getElementById("entry-state").className = "entry-state";
  form.closest(".entry-card").classList.remove("saved");
  setFeedback("entry-state", "Unsaved");
  setFeedback("save-message", "");
});

root.addEventListener("submit", async event => {
  event.preventDefault();
  if (saving) return;
  const form = event.target;
  if (form.id === "auth-form") {
    const submit = form.querySelector('[type="submit"]');
    const label = submit.querySelector("span");
    submit.disabled = true;
    label.textContent = stages[stage].busy;
    setFeedback("auth-error", "");
    try {
      await submitLogin(form);
    } catch (error) {
      setFeedback("auth-error", error.message);
    } finally {
      submit.disabled = false;
      label.textContent = stages[stage].submit;
    }
    return;
  }
  if (form.id !== "entry") return;
  const saved = entries.find(e => e.date === day);
  const found = readForm(form);
  if (found.sleepMinutes > 1440) {
    form.elements.hours.setCustomValidity("Sleep can total at most 24 hours.");
    form.reportValidity();
    return;
  }
  const changes = Object.entries(found).filter(([id, value]) => value !== saved?.[id]);
  if (!changes.length) {
    if (!saved) return setFeedback("save-message", "Fill in at least one value.");
    dirty = false;
    editing = null;
    return renderJournal();
  }
  saving = true;
  ++pending; // A refresh that is still running would bring back the old values.
  form.inert = true;
  setFeedback("save-message", "Saving…");
  try {
    const result = await entriesRequest("/entries/" + day, {...Object.fromEntries(changes), version: saved?.version || 0});
    entries = entries.filter(e => e.date !== day).concat(result).sort((a, b) => a.date.localeCompare(b.date));
    dirty = false;
    editing = null;
    message = changes.length === 1 ? habits[changes[0][0]].label + " saved." : "Entry saved for " + shortDate(day) + ".";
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

window.addEventListener("themechange", () => {
  unmountChart();
  mountChart(document.getElementById("chart"), entries || [], day, period, habit);
});

// Close the settings menu like any other menu.
document.addEventListener("click", event => {
  const menu = root.querySelector("details.account[open]");
  if (menu && !menu.contains(event.target)) menu.open = false;
});
document.addEventListener("keydown", event => {
  const menu = root.querySelector("details.account[open]");
  if (event.key !== "Escape" || !menu) return;
  menu.open = false;
  menu.querySelector("summary").focus();
});

// The Android app can stay open overnight. Move an untouched check-in to the new day.
let shownToday = dayKey();
document.addEventListener("visibilitychange", () => {
  const today = dayKey();
  if (document.hidden || !auth.username) return;
  const move = today !== shownToday && day === shownToday && !dirty && !saving;
  shownToday = today;
  if (move) selectDay(today);
  else refreshEntries();
});

window.addEventListener("beforeunload", event => {
  if (dirty) { event.preventDefault(); event.returnValue = ""; }
});

async function boot() {
  try {
    auth = await initialize();
    if (auth.username) return await loadJournal();
    renderLogin();
  } catch (error) {
    root.innerHTML = `<main id="main" class="loading"><h1>AbendLog</h1><p>${escape(error.message)}</p><button class="primary" data-action="restart">Try again</button></main>`;
  }
}
boot();
