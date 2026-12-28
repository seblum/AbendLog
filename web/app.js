import {choosePassword, entriesRequest, forgetCloudSession, initialize, resetPassword, sendResetCode, signIn, signOut} from "./auth.js";
import {mountChart, unmountChart} from "./chart.js";
import {icon} from "./icons.js";
import {dayKey, fullDate, habits, isDue, offset, rating, shortDate, summary, valueText, waterLabels, waterRanges} from "./journal.js";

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
let unsaved = []; // Changes on their way to the server, oldest first: {date, id, value}.
let sending = false;
let saveError = "";
let typing; // Timer while a number is being typed.
let editing = null; // The one habit being changed.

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
    <label class="date-picker">${icon("calendar")}<span>${shortDate(day, {weekday: "short", day: "numeric", month: "short", year: "numeric"})}</span>
    <input type="date" id="day" aria-label="${view === "trends" ? "Period ending" : "Entry date"}" value="${day}" max="${dayKey()}"></label>
    <button class="date-arrow" data-delta="${delta}" aria-label="Next ${delta === 1 ? "day" : "period"}" ${day >= dayKey() ? "disabled" : ""}>${icon("right")}</button>
    ${day !== dayKey() ? '<button class="today-btn" data-action="today">Today</button>' : ""}
  </div>`;
}

const rated = (id, value) => value === undefined ? "" : `data-rate="${rating(id, value)}"`;
const entryFor = date => entries.find(e => e.date === date);

function choices(id, value, options) {
  return `<div class="choices" role="group" aria-label="${habits[id].label}">${options.map(([option, label, description]) =>
    `<button class="choice" data-value="${option}" aria-pressed="${option === value}" title="${escape(description || label)}" ${option === value ? rated(id, value) : ""}>${escape(label)}</button>`).join("")}</div>`;
}
const yesNo = (id, value) => choices(id, value, [[false, "No"], [true, "Yes"]]);
const tapAgain = "Tap your choice again to remove it.";
const controls = {
  sleepMinutes: {helper: "Last night's sleep", hint: "Saved as you type. Clear both fields to remove it.", control: (id, sleep) => `<div class="sleep-inputs" ${rated(id, sleep)}>
    <label><input aria-label="Hours of sleep" name="hours" type="number" inputmode="numeric" min="0" max="24" step="1" placeholder="0" value="${sleep === undefined ? "" : Math.floor(sleep / 60)}"><span>h</span></label>
    <label><input aria-label="Minutes of sleep" name="minutes" type="number" inputmode="numeric" min="0" max="59" step="1" placeholder="00" value="${sleep === undefined ? "" : String(sleep % 60).padStart(2, "0")}"><span>min</span></label></div>`},
  waterBand: {helper: "Highest threshold you passed", hint: tapAgain, control: (id, band) => choices(id, band, waterLabels.map((label, i) => [i, label, waterRanges[i]]))},
  coffeeCups: {helper: "Cups you drank today", hint: "Go below 0 to remove it.", control: (id, count) => `<div class="stepper" ${rated(id, count)}><button data-step="-1" aria-label="One cup less">−</button>
    <input name="cups" type="number" inputmode="numeric" min="0" max="30" step="1" placeholder="–" aria-label="Cups of coffee" value="${count ?? ""}">
    <button data-step="1" aria-label="One cup more">+</button><span>cups</span></div>`},
  sport: {helper: "Did you exercise?", hint: tapAgain, control: yesNo},
  meat: {helper: "Did you eat meat?", hint: tapAgain, control: yesNo},
  sweets: {helper: "Did you eat sweets?", hint: tapAgain, control: yesNo},
  alcohol: {helper: "Did you drink alcohol?", hint: tapAgain, control: yesNo},
  memes: {helper: "Did you look at memes?", hint: tapAgain, control: yesNo},
  adult: {helper: "Did you watch adult content?", hint: tapAgain, control: yesNo},
  fluoride: {helper: "Did you use the elmex gelée this week?", hint: tapAgain, control: yesNo},
};

const tileText = (id, value) => value === undefined ? "Add" : id === "waterBand" ? waterLabels[value] : valueText(id, value);

function tiles() {
  const entry = entryFor(day);
  const due = Object.entries(habits).filter(([id]) => isDue(id, day));
  return `<div class="points" style="--tiles: ${due.length === 10 ? 5 : due.length}; --phone-tiles: ${due.length === 10 ? 5 : due.length % 3 ? 4 : 3}">${due.map(([id, h]) =>
    `<button class="point" data-point="${id}" aria-expanded="${editing === id}" ${rated(id, entry?.[id])}>${icon(h.icon)}<span>${h.label}</span><strong>${escape(tileText(id, entry?.[id]))}</strong></button>`).join("")}</div>`;
}

function entryCard() {
  const {helper, hint, control} = controls[editing] || {hint: "Tap a value to add or change it."};
  return `<section class="card entry-card"><h2>Daily entry</h2>${tiles()}
    ${editing ? `<div class="entry-row" data-row="${editing}"><div class="field-intro"><span class="tile">${icon(habits[editing].icon)}</span><div><h3>${habits[editing].label}</h3><small>${helper}</small></div></div>${control(editing, entryFor(day)?.[editing])}</div>` : ""}
    <p class="entry-hint"><small>${hint}</small></p><div id="save-state" class="save-state" role="status">${saveState()}</div></section>`;
}
const saveState = () => saveError ? `${escape(saveError)} <button class="text-btn" data-action="retry">Try again</button>` : "";

// Redraws only the card, so the page neither jumps nor flashes.
function renderCard(focus) {
  const card = root.querySelector(".entry-card");
  if (!card) return;
  card.outerHTML = entryCard();
  if (focus) root.querySelector(".entry-card " + focus)?.focus({preventScroll: true});
}

function applyChange(entry, {id, value}) {
  if (value === undefined) delete entry[id];
  else entry[id] = value;
}

// Shows a change at once and saves it in the background. Undefined removes the value.
function change(id, value) {
  if (entryFor(day)?.[id] === value) return;
  ++pending; // A refresh that is still running would bring back the old value.
  if (!entryFor(day)) entries = entries.concat({date: day, version: 0}).sort((a, b) => a.date.localeCompare(b.date));
  const next = {date: day, id, value};
  applyChange(entryFor(day), next);
  // A newer choice replaces one that still waits. The first one may already be on its way.
  unsaved = unsaved.filter((c, i) => (sending && i === 0) || c.date !== day || c.id !== id).concat(next);
  sendChanges();
}

async function sendChanges() {
  if (sending || !unsaved.length) return;
  sending = true;
  saveError = "";
  try {
    while (unsaved.length) {
      await sendChange(unsaved[0]);
      unsaved.shift();
    }
  } catch (error) {
    if (!entries) return; // Signed out in the meantime.
    if (error.status === 401) return expiredSession();
    saveError = error.status ? error.message : "Not saved yet. Check your internet connection.";
  } finally {
    sending = false;
    const state = document.getElementById("save-state");
    if (state) state.innerHTML = saveState() || '<span class="sr-only">Saved.</span>';
  }
}

async function sendChange(next, retry = true) {
  const {date, id, value} = next;
  try {
    const saved = await entriesRequest("/entries/" + date, {[id]: value ?? null, version: entryFor(date).version});
    entryFor(date).version = saved.version;
  } catch (error) {
    if (error.status !== 409 || !retry) throw error;
    // Another device changed this day. Take its values and put your waiting changes on top.
    const [latest = {date, version: 0}] = (await entriesRequest("/entries?" + new URLSearchParams({from: date, to: date}))).entries;
    unsaved.filter(c => c.date === date).forEach(c => applyChange(latest, c));
    entries = entries.map(e => e.date === date ? latest : e);
    showTyped();
    await sendChange(next, false);
  }
}

// Updates values and colors in place. Replacing elements here would swallow the tap that ended the typing.
function showTyped() {
  const entry = entryFor(day);
  const color = (el, id) => {
    if (entry?.[id] === undefined) delete el.dataset.rate;
    else el.dataset.rate = rating(id, entry[id]);
  };
  for (const tile of root.querySelectorAll(".point")) {
    color(tile, tile.dataset.point);
    tile.querySelector("strong").textContent = tileText(tile.dataset.point, entry?.[tile.dataset.point]);
  }
  const control = root.querySelector(".sleep-inputs, .stepper");
  if (control) color(control, editing);
}

function saveTyped(finished) {
  clearTimeout(typing);
  typing = undefined;
  const inputs = [...root.querySelectorAll(".entry-row input")];
  if (!inputs.length) return;
  const numbers = inputs.map(input => Number(input.value));
  const total = editing === "sleepMinutes" ? numbers[0] * 60 + numbers[1] : numbers[0];
  if (inputs.some(input => !input.checkValidity()) || (editing === "sleepMinutes" && total > 1440)) {
    document.getElementById("save-state").textContent = editing === "sleepMinutes" ? "Enter at most 24 hours, and minutes from 0 to 59." : "Enter between 0 and 30 cups.";
    return;
  }
  const empty = inputs.every(input => input.value === "");
  if (empty && !finished) return; // Probably about to type a new number.
  document.getElementById("save-state").innerHTML = saveState();
  change(editing, empty ? undefined : total);
  showTyped();
}

const periodName = days => days === 365 ? "1 year" : days + " days";

function trends() {
  const range = entries.filter(e => e.date >= offset(day, 1 - period) && e.date <= day && e[habit] !== undefined);
  const stat = summary(range, habit);
  return `<section class="card trends-card"><div class="card-head"><h2>Habit history</h2><label class="period-label"><span class="sr-only">Chart range</span><select id="period">
    ${[7, 30, 90, 365].map(p => `<option value="${p}" ${p === period ? "selected" : ""}>${periodName(p)}</option>`).join("")}</select></label></div>
    <div class="habit-tabs" aria-label="Charted habit">${Object.entries(habits).map(([id, h]) =>
      `<button aria-pressed="${habit === id}" data-habit="${id}">${icon(h.icon)}${h.label}</button>`).join("")}</div>
    <div class="chart-heading"><div><div class="stat">${escape(stat.number)}</div><span class="stat-label">${escape(stat.label)}</span></div></div>
    <canvas id="chart" class="full-chart" tabindex="0" role="img" aria-label="${habits[habit].label} over ${periodName(period)}. Use left and right arrow keys to inspect dates. Daily values are also in the Entries tab."></canvas>
    <div class="chart-foot"><output id="chart-value" aria-live="polite"></output></div>
    ${range.length ? "" : '<p class="empty-copy">Save a check-in or choose an earlier period to see your history.</p>'}
  </section>`;
}

// A day whose values were all removed again does not count.
const loggedDays = () => (entries || []).filter(e => Object.keys(habits).some(id => e[id] !== undefined));

function entriesTable() {
  const logged = loggedDays();
  if (!logged.length) return '<section class="card table-card"><p class="empty-copy">Your saved check-ins will appear here.</p></section>';
  const columns = Object.entries(habits);
  let month = "";
  const rows = logged.reverse().map(e => {
    const heading = e.date.slice(0, 7) === month ? "" :
      `<tr class="month"><th colspan="${columns.length + 1}" scope="colgroup">${shortDate(e.date, {month: "long", year: "numeric"})}</th></tr>`;
    month = e.date.slice(0, 7);
    return `${heading}<tr><th scope="row"><button class="table-link" data-day="${e.date}" aria-label="Open ${fullDate(e.date)}">${shortDate(e.date, {weekday: "short", day: "numeric"})}</button></th>
      ${columns.map(([id]) => {
        if (!isDue(id, e.date) && e[id] === undefined) return "<td></td>";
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
  const logged = loggedDays();
  const title = table ? "All entries" : trend ? "Your habit trends" : "Evening check-in";
  const subtitle = !table ? (trend ? "Period ending " : "") + shortDate(day, {weekday: "long", day: "numeric", month: "long"}) :
    logged.length ? `${logged.length} ${logged.length === 1 ? "day" : "days"} logged since ${shortDate(logged[0].date, {day: "numeric", month: "long", year: "numeric"})}` : "Every saved check-in";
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
  unsaved = [];
  saveError = "";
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
    renderJournal();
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
  if (!entries || unsaved.length || typing || Date.now() - loadedAt < 60000) return;
  const ticket = ++pending;
  loadedAt = Date.now();
  try {
    const found = await fetchEntries();
    if (ticket !== pending || typing || JSON.stringify(found) === JSON.stringify(entries)) return;
    entries = found;
    renderJournal();
  } catch (error) {
    // Keep showing the saved copy. The next refresh or save reports lasting problems.
    if (ticket === pending && error.status === 401) expiredSession();
  }
}

function expiredSession() {
  ++pending;
  unsaved = [];
  saveError = "";
  entries = undefined;
  forgetCloudSession();
  auth = {...auth, username: null, needsSetup: false};
  renderLogin("login", "Your session has ended. Sign in to open your journal.");
}

function selectDay(next, nextView = view, edit = null) {
  if (!next || !/^\d{4}-\d{2}-\d{2}$/.test(next) || next > dayKey()) {
    const picker = document.getElementById("day");
    if (picker) picker.value = day;
    return;
  }
  day = next;
  view = nextView;
  editing = edit;
  renderJournal();
  refreshEntries();
}

function setFeedback(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

root.addEventListener("click", async event => {
  const button = event.target.closest("button");
  if (!button) return;
  const {action, delta, day: target, habit: metric, step, point, value, view: page} = button.dataset;
  if (step) {
    // Below 0 cups there is no value. From there, minus starts at 0 and plus at 1.
    const now = entryFor(day)?.coffeeCups;
    const next = now === undefined ? (step === "1" ? 1 : 0) : Math.min(30, now + Number(step));
    change("coffeeCups", next < 0 ? undefined : next);
    renderCard(`[data-step="${step}"]`);
  } else if (value) {
    const chosen = JSON.parse(value);
    change(editing, chosen === entryFor(day)?.[editing] ? undefined : chosen);
    renderCard(`[data-value="${value}"]`);
  } else if (page && page !== view) {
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
    selectDay(target, "checkin", point);
  } else if (point) {
    editing = editing === point ? null : point;
    renderCard(`[data-point="${point}"]`);
  } else if (action === "today") {
    selectDay(dayKey());
  } else if (action === "logout" && (!unsaved.length || window.confirm("Your last change is not saved yet. Sign out anyway?"))) {
    try {
      await signOut(auth.mode);
      ++pending;
      unsaved = [];
      saveError = "";
      entries = undefined;
      view = "checkin";
      auth = {...auth, username: null, needsSetup: false};
      renderLogin();
    } catch (error) { window.alert(error.message); }
  } else if (action === "reload") {
    await loadJournal();
  } else if (action === "retry") {
    sendChanges();
  } else if (action === "restart") {
    await boot();
  } else if (action === "forgot" || action === "back") {
    const username = root.querySelector('[name="username"]')?.value.trim();
    renderLogin(action === "forgot" ? "forgot" : "login", "", username);
  }
});

root.addEventListener("change", event => {
  if (event.target.closest(".entry-row")) saveTyped(true);
  if (event.target.name === "theme") window.abendlogTheme.choose(event.target.value);
  if (event.target.id === "day") selectDay(event.target.value);
  if (event.target.id === "period") {
    period = Number(event.target.value);
    renderJournal();
    document.getElementById("period").focus({preventScroll: true});
  }
});

root.addEventListener("input", event => {
  if (!event.target.closest(".entry-row")) return;
  clearTimeout(typing);
  typing = setTimeout(saveTyped, 900);
});

root.addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.target;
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

window.addEventListener("online", sendChanges);

// The Android app can stay open overnight. Move on to the new day when it comes back.
let shownToday = dayKey();
document.addEventListener("visibilitychange", () => {
  const today = dayKey();
  if (!auth.username || !entries) return;
  if (document.hidden) return typing && saveTyped(true);
  const move = today !== shownToday && day === shownToday;
  shownToday = today;
  if (move) selectDay(today);
  else refreshEntries();
  sendChanges();
});

window.addEventListener("beforeunload", event => {
  if (typing) saveTyped(true);
  if (unsaved.length) { event.preventDefault(); event.returnValue = ""; }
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
