"use strict";

const STORAGE_KEY = "shiftlog-offline-data-v1";
const colours = ["#111111", "#e45a52", "#ef7d2e", "#e3b632", "#58bd68", "#4fb4aa", "#4d7fe5", "#5143d9", "#743ce0", "#d64a91", "#737984"];

const defaultState = {
  version: 1,
  settings: {
    name: "",
    locale: "en-AU",
    currency: "AUD",
    hourlyRate: 35,
    taxRate: 20,
    taxMethod: "percent",
    fixedFortnightTax: 0,
    superRate: 12,
    standardFortnightHours: 76,
    fortnightTaxableAllowance: 0,
    fortnightAnchor: "",
    salarySacrificeEnabled: false,
    salarySacrificeType: "fortnightly",
    salarySacrificeValue: 0,
    salarySacrificeDestination: "super",
    defaultBreak: 30,
    theme: "light",
    accent: "#111111",
    background: "none",
    premiumsEnabled: true,
    overtimeEnabled: false,
    saturdayMultiplier: 1.25,
    sundayMultiplier: 1.5,
    publicHolidayMultiplier: 2.25,
    eveningMultiplier: 1.15,
    eveningStart: "18:00",
    overtimeAfter: 8,
    doubleAfter: 10,
    overtimeMultiplier: 1.5,
    doubleMultiplier: 2
  },
  shifts: [],
  transactions: [],
  budgets: [],
  goals: [],
  templates: [
    { id: "default-day", name: "Day shift", title: "Shift", location: "", start: "09:00", end: "17:00", breakMinutes: 30, colour: "#111111" }
  ]
};

let state = loadState();
let view = "overview";
let entryTab = "overview";
let entryFilter = "all";
let calendarMonth = startOfMonth(new Date());
let statisticsPeriod = "fortnight";
let statisticsAnchor = new Date();
let selectedDate = todayISO();
let toastTimer;

const app = document.querySelector("#app");
const shiftDialog = document.querySelector("#shiftDialog");
const entryDialog = document.querySelector("#entryDialog");
const goalDialog = document.querySelector("#goalDialog");
const quickAdd = document.querySelector("#quickAdd");

function loadState() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!stored) return structuredClone(defaultState);
    return {
      ...structuredClone(defaultState),
      ...stored,
      settings: { ...defaultState.settings, ...(stored.settings || {}) },
      shifts: Array.isArray(stored.shifts) ? stored.shifts : [],
      transactions: Array.isArray(stored.transactions) ? stored.transactions : [],
      budgets: Array.isArray(stored.budgets) ? stored.budgets : [],
      goals: Array.isArray(stored.goals) ? stored.goals : [],
      templates: Array.isArray(stored.templates) && stored.templates.length ? stored.templates : structuredClone(defaultState.templates)
    };
  } catch {
    return structuredClone(defaultState);
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function uid(prefix = "item") {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function esc(value = "") {
  return String(value).replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
}

function icon(name, className = "") {
  return `<svg class="${className}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

function localISO(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function todayISO() { return localISO(new Date()); }
function parseDate(value) {
  const [year, month, day] = String(value).split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}
function startOfMonth(date) { return new Date(date.getFullYear(), date.getMonth(), 1, 12); }
function addDays(date, days) { const next = new Date(date); next.setDate(next.getDate() + days); return next; }
function addMonths(date, months) { return new Date(date.getFullYear(), date.getMonth() + months, 1, 12); }
function monthKey(date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`; }
function daysBetween(start, end) { return Math.round((parseDate(localISO(end)) - parseDate(localISO(start))) / 86400000); }
function currentMonday() { const date = new Date(); const day = date.getDay(); return addDays(date, day === 0 ? -6 : 1 - day); }

function dateLabel(value, options = { day: "numeric", month: "short", year: "numeric" }) {
  return new Intl.DateTimeFormat(state.settings.locale, options).format(parseDate(value));
}

function monthLabel(date) {
  return new Intl.DateTimeFormat(state.settings.locale, { month: "long", year: "numeric" }).format(date);
}

function weekdayLabel(value, style = "long") {
  return new Intl.DateTimeFormat(state.settings.locale, { weekday: style }).format(parseDate(value));
}

function money(value, digits = 2) {
  return new Intl.NumberFormat(state.settings.locale, { style: "currency", currency: state.settings.currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(value) || 0);
}

function timeLabel(value) {
  if (!value) return "";
  const [hour, minute] = value.split(":").map(Number);
  return new Intl.DateTimeFormat(state.settings.locale, { hour: "numeric", minute: "2-digit" }).format(new Date(2000, 0, 1, hour, minute));
}

function minutesBetween(start, end) {
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  let minutes = eh * 60 + em - (sh * 60 + sm);
  if (minutes <= 0) minutes += 24 * 60;
  return minutes;
}

function shiftHours(shift) {
  const paidHours = Number(shift.paidHours);
  if (paidHours > 0) return paidHours;
  return Math.max(0, (minutesBetween(shift.start, shift.end) - Number(shift.breakMinutes || 0)) / 60);
}

function shiftPayBreakdown(shift) {
  const hours = shiftHours(shift);
  const rate = Number(shift.wage || state.settings.hourlyRate);
  const basePay = hours * rate;
  if (!shift.premiums || !state.settings.premiumsEnabled) {
    return { hours, basePay, premiumPay: 0, gross: basePay, superable: basePay, overtimeHours: 0 };
  }

  const day = parseDate(shift.date).getDay();
  let dayMultiplier = 1;
  if (shift.publicHoliday) dayMultiplier = Number(state.settings.publicHolidayMultiplier);
  else if (day === 6) dayMultiplier = Number(state.settings.saturdayMultiplier);
  else if (day === 0) dayMultiplier = Number(state.settings.sundayMultiplier);
  else if (shift.start >= state.settings.eveningStart) dayMultiplier = Number(state.settings.eveningMultiplier);

  let regularHours = hours;
  let overtimeHours = 0;
  let doubleTimeHours = 0;
  if (state.settings.overtimeEnabled) {
    const overtimeAfter = Number(state.settings.overtimeAfter);
    const doubleAfter = Math.max(overtimeAfter, Number(state.settings.doubleAfter));
    regularHours = Math.min(hours, overtimeAfter);
    overtimeHours = Math.min(Math.max(hours - overtimeAfter, 0), doubleAfter - overtimeAfter);
    doubleTimeHours = Math.max(hours - doubleAfter, 0);
  }
  const ordinaryPay = regularHours * rate * dayMultiplier;
  const overtimePay = rate * (
    overtimeHours * Math.max(dayMultiplier, Number(state.settings.overtimeMultiplier)) +
    doubleTimeHours * Math.max(dayMultiplier, Number(state.settings.doubleMultiplier))
  );
  const gross = ordinaryPay + overtimePay;
  return { hours, basePay, premiumPay: gross - basePay, gross, superable: ordinaryPay, overtimeHours: overtimeHours + doubleTimeHours };
}

function shiftPay(shift) { return shiftPayBreakdown(shift).gross; }

function sum(items, getter) { return items.reduce((total, item) => total + getter(item), 0); }
function shiftsForMonth(date) { const key = monthKey(date); return state.shifts.filter((shift) => shift.date.startsWith(key)); }
function shiftsForRange(start, end) { const from = localISO(start); const to = localISO(end); return state.shifts.filter((shift) => shift.date >= from && shift.date <= to); }
function shiftsForDate(date) { return state.shifts.filter((shift) => shift.date === date).sort((a, b) => a.start.localeCompare(b.start)); }
function transactionsForMonth(date) { const key = monthKey(date); return state.transactions.filter((entry) => entry.date.startsWith(key)); }
function greeting() { const hour = new Date().getHours(); return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"; }

function salarySacrificeAmount(gross, periodDays) {
  if (!state.settings.salarySacrificeEnabled || gross <= 0) return 0;
  const value = Math.max(0, Number(state.settings.salarySacrificeValue) || 0);
  const amount = state.settings.salarySacrificeType === "percent" ? gross * value / 100 : value * periodDays / 14;
  return Math.min(gross, amount);
}

function taxableAllowanceAmount(periodDays, hasEarnings) {
  if (!hasEarnings) return 0;
  return Math.max(0, Number(state.settings.fortnightTaxableAllowance) || 0) * periodDays / 14;
}

function periodPayBreakdown(shifts) {
  return shifts.reduce((total, shift) => {
    const pay = shiftPayBreakdown(shift);
    total.scheduledHours += minutesBetween(shift.start, shift.end) / 60;
    total.breakHours += Number(shift.breakMinutes || 0) / 60;
    total.paidHours += pay.hours;
    total.basePay += pay.basePay;
    total.premiumPay += pay.premiumPay;
    total.gross += pay.gross;
    total.superable += pay.superable;
    total.overtimeHours += pay.overtimeHours;
    if (Number(shift.paidHours) > 0) total.overrideCount += 1;
    return total;
  }, { scheduledHours: 0, breakHours: 0, paidHours: 0, basePay: 0, premiumPay: 0, gross: 0, superable: 0, overtimeHours: 0, overrideCount: 0 });
}

function financialSummary(ordinaryGross, periodDays, superableGross = ordinaryGross) {
  const taxableAllowance = taxableAllowanceAmount(periodDays, ordinaryGross > 0);
  const gross = ordinaryGross + taxableAllowance;
  const sacrifice = salarySacrificeAmount(gross, periodDays);
  const taxable = Math.max(0, gross - sacrifice);
  const estimatedTax = state.settings.taxMethod === "fixed"
    ? Math.max(0, Number(state.settings.fixedFortnightTax) || 0) * periodDays / 14
    : taxable * Number(state.settings.taxRate) / 100;
  const tax = Math.min(taxable, estimatedTax);
  const employerSuper = superableGross * Number(state.settings.superRate) / 100;
  const sacrificedToSuper = state.settings.salarySacrificeDestination === "super" ? sacrifice : 0;
  return { ordinaryGross, taxableAllowance, gross, sacrifice, taxable, tax, net: gross - sacrifice - tax, employerSuper, totalSuper: employerSuper + sacrificedToSuper };
}

function statisticsRange() {
  if (statisticsPeriod === "month") {
    const start = startOfMonth(statisticsAnchor);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 0, 12);
    const previousStart = addMonths(start, -1);
    const previousEnd = new Date(previousStart.getFullYear(), previousStart.getMonth() + 1, 0, 12);
    return { start, end, previousStart, previousEnd, days: end.getDate(), label: monthLabel(start), comparison: "previous month" };
  }
  const anchor = state.settings.fortnightAnchor ? parseDate(state.settings.fortnightAnchor) : currentMonday();
  const cycle = Math.floor(daysBetween(anchor, statisticsAnchor) / 14);
  const start = addDays(anchor, cycle * 14);
  const end = addDays(start, 13);
  return { start, end, previousStart: addDays(start, -14), previousEnd: addDays(start, -1), days: 14, label: `${dateLabel(localISO(start), { day: "numeric", month: "short" })} - ${dateLabel(localISO(end), { day: "numeric", month: "short", year: "numeric" })}`, comparison: "previous fortnight" };
}

function applyAppearance() {
  document.documentElement.dataset.theme = state.settings.theme;
  document.documentElement.style.setProperty("--accent", state.settings.accent);
  const rgb = hexToRgb(state.settings.accent);
  document.documentElement.style.setProperty("--accent-rgb", rgb.join(", "));
  document.documentElement.style.setProperty("--accent-text", luminance(rgb) > .58 ? "#101010" : "#ffffff");
  document.body.style.setProperty("--custom-background", state.settings.background === "none" ? "none" : `linear-gradient(rgba(244,243,239,.78), rgba(244,243,239,.88)), url(${JSON.stringify(state.settings.background)})`);
  document.querySelector('meta[name="theme-color"]').content = state.settings.theme === "dark" ? "#090909" : "#f4f3ef";
}

function hexToRgb(hex) {
  const value = hex.replace("#", "");
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
}
function luminance([r, g, b]) { return (.299 * r + .587 * g + .114 * b) / 255; }

function header(title, eyebrow = "") {
  return `<header class="app-header"><div>${eyebrow ? `<p class="eyebrow">${esc(eyebrow)}</p>` : ""}<h1>${esc(title)}</h1></div><button class="round-button" data-view="settings" aria-label="Settings">${icon("settings")}</button></header>`;
}

function render() {
  document.querySelectorAll(".nav-item").forEach((button) => button.classList.toggle("is-active", button.dataset.view === view));
  quickAdd.setAttribute("aria-label", view === "entries" ? "Add entry" : view === "settings" ? "Add shift template" : "Add shift");
  app.innerHTML = ({ overview: renderOverview, schedule: renderSchedule, entries: renderEntries, statistics: renderStatistics, settings: renderSettings })[view]();
  applyAppearance();
}

function renderOverview() {
  const range = statisticsRange();
  const periodShifts = shiftsForRange(range.start, range.end);
  const pay = periodPayBreakdown(periodShifts);
  const hours = pay.paidHours;
  const finances = financialSummary(pay.gross, range.days, pay.superable);
  const gross = finances.gross;
  const todayShifts = shiftsForDate(todayISO());
  const forecast = calculateForecast();
  const chart = periodEarningsPath(periodShifts, range.start, range.end, 120, 10);
  const targetHours = statisticsPeriod === "fortnight" ? Number(state.settings.standardFortnightHours) : Number(state.settings.standardFortnightHours) * range.days / 14;
  const isCurrent = todayISO() >= localISO(range.start) && todayISO() <= localISO(range.end);
  return `${header(`${greeting()}${state.settings.name ? `, ${state.settings.name}` : ""}`, dateLabel(todayISO(), { weekday: "long", day: "numeric", month: "long" }))}
    <div class="segmented overview-period-toggle"><button data-stat-period="fortnight" class="${statisticsPeriod === "fortnight" ? "is-active" : ""}">Fortnight</button><button data-stat-period="month" class="${statisticsPeriod === "month" ? "is-active" : ""}">Month</button></div>
    <section class="hero-card card">
      <div class="hero-top"><div><p class="subtle">${range.label}</p><span class="pill is-dark">${isCurrent ? "Current" : "Selected"}</span></div><div class="hero-period-actions"><button class="icon-button" data-action="stats-prev" aria-label="Previous ${statisticsPeriod}">${icon("back")}</button><button class="icon-button" data-action="stats-next" aria-label="Next ${statisticsPeriod}">${icon("chevron")}</button></div></div>
      <p class="eyebrow" style="margin-top:20px">Gross earnings</p><div class="metric-big">${money(gross)}</div>
      <svg class="hero-chart" viewBox="0 0 600 120" preserveAspectRatio="none"><path class="fill" d="${chart} L 600 120 L 0 120 Z"/><path d="${chart}"/></svg>
      <div class="summary-row"><div class="mini-metric"><strong>${hours.toFixed(1)}</strong><span>of ${targetHours.toFixed(1)} hours</span></div><div class="mini-metric"><strong>${periodShifts.length}</strong><span>Shifts</span></div><div class="mini-metric"><strong>${money(finances.totalSuper, 0)}</strong><span>Super est.</span></div></div>
    </section>
    <section class="section"><div class="section-heading"><div><h2>Pay calculation</h2><p class="subtle">See exactly how the estimate is built</p></div><button class="link-button" data-view="statistics">Full statistics</button></div>${renderPayAudit(pay, finances)}</section>
    <section class="section"><div class="section-heading"><div><h2>Today</h2><p class="subtle">Quick overview</p></div></div>${todayShifts.length ? `<div class="card list">${todayShifts.map(shiftRow).join("")}</div>` : `<div class="today-card card"><div><div class="today-icon">${icon("calendar")}</div><h2>Off</h2><p class="subtle">No shifts planned</p><button class="primary-button" data-action="add-shift">Plan a shift</button></div></div>`}</section>
    <section class="section"><div class="section-heading"><div><h2>Forecasts</h2><p class="subtle">Based on your current work pattern</p></div></div><div class="forecast-strip">
      ${forecastCard("This month", forecast.month, "Scheduled shifts plus a projection based on earnings recorded so far this month.")}
      ${forecastCard("Next 30 days", forecast.next30, "Total estimated earnings from shifts already scheduled in the next 30 days.")}
      ${forecastCard("Estimated take-home", forecast.net, `Forecast after salary sacrifice and your chosen ${state.settings.taxRate}% tax estimate.`)}
      ${forecastCard("Estimated super", forecast.super, state.settings.salarySacrificeEnabled && state.settings.salarySacrificeDestination === "super" ? "Employer super plus your forecast salary sacrifice." : `${state.settings.superRate}% employer super on forecast gross earnings.`)}
    </div></section>
    <section class="section"><div class="section-heading"><div><h2>Active goals</h2><p class="subtle">Track earnings and hours</p></div><button class="link-button" data-action="add-goal">Add goal</button></div>${renderGoals(gross, hours)}</section>`;
}

function renderPayAudit(pay, finances) {
  const hourCopy = pay.overrideCount ? `${pay.overrideCount} shift${pay.overrideCount === 1 ? " uses" : "s use"} a paid-hours override` : `${pay.scheduledHours.toFixed(1)} scheduled less ${pay.breakHours.toFixed(1)} unpaid break hours`;
  return `<div class="card pay-audit"><div class="pay-audit-grid">
    <div><span>Paid hours</span><strong>${pay.paidHours.toFixed(2)} h</strong><small>${esc(hourCopy)}</small></div>
    <div><span>Base earnings</span><strong>${money(pay.basePay)}</strong><small>Paid hours at each shift's base rate</small></div>
    <div><span>Penalty and overtime uplift</span><strong>${money(pay.premiumPay)}</strong><small>${state.settings.overtimeEnabled ? `${pay.overtimeHours.toFixed(2)} overtime hours included` : "Daily overtime is off; weekend and shift penalties may apply"}</small></div>
    <div><span>Taxable allowances</span><strong>${money(finances.taxableAllowance)}</strong><small>Recurring allowance added before deductions</small></div>
    <div><span>Estimated deductions</span><strong>-${money(finances.tax + finances.sacrifice)}</strong><small>PAYG estimate plus salary sacrifice</small></div>
  </div><div class="pay-audit-lines"><span>Total taxable payments <strong>${money(finances.gross)}</strong></span><span>Taxable income after sacrifice <strong>${money(finances.taxable)}</strong></span><span>${state.settings.taxMethod === "fixed" ? "Fixed PAYG estimate" : `${state.settings.taxRate}% tax estimate`} <strong>-${money(finances.tax)}</strong></span></div><div class="pay-audit-total"><span>Estimated take-home</span><strong>${money(finances.net)}</strong></div></div>`;
}

function shiftRow(shift) {
  return `<button class="list-row" data-action="edit-shift" data-id="${shift.id}"><span class="status-dot" style="--item-colour:${esc(shift.colour || state.settings.accent)}"></span><span class="content"><strong>${esc(shift.title || "Shift")}</strong><span>${dateLabel(shift.date, { weekday: "short", day: "numeric", month: "short" })} / ${timeLabel(shift.start)} - ${timeLabel(shift.end)}${shift.location ? ` / ${esc(shift.location)}` : ""}</span></span><span class="trailing"><strong>${money(shiftPay(shift))}</strong><span>${shiftHours(shift).toFixed(1)} h</span></span>${icon("chevron")}</button>`;
}

function emptyCard(iconName, title, copy) {
  return `<div class="card empty-state"><div>${icon(iconName)}<h3>${esc(title)}</h3><p>${esc(copy)}</p></div></div>`;
}

function forecastCard(title, value, copy) {
  return `<article class="forecast-card card"><h3>${esc(title)}</h3><div class="metric-big">${money(value, 0)}</div><p class="subtle forecast-explanation">${esc(copy)}</p></article>`;
}

function calculateForecast() {
  const today = new Date();
  const month = shiftsForMonth(today);
  const bookedPay = periodPayBreakdown(month);
  const booked = bookedPay.gross;
  const elapsed = Math.max(1, today.getDate());
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const completed = month.filter((shift) => shift.date <= todayISO());
  const completedPay = periodPayBreakdown(completed);
  const projected = completed.length ? completedPay.gross / elapsed * daysInMonth : booked;
  const monthProjection = Math.max(booked, projected);
  const superableRatio = completedPay.gross ? completedPay.superable / completedPay.gross : bookedPay.gross ? bookedPay.superable / bookedPay.gross : 1;
  const superableProjection = monthProjection === booked ? bookedPay.superable : monthProjection * superableRatio;
  const nextDate = addDays(today, 30);
  const next30Shifts = state.shifts.filter((shift) => shift.date >= todayISO() && parseDate(shift.date) <= nextDate);
  const next30Pay = periodPayBreakdown(next30Shifts);
  const finances = financialSummary(monthProjection, daysInMonth, superableProjection);
  const next30Finances = financialSummary(next30Pay.gross, 30, next30Pay.superable);
  return { month: finances.gross, next30: next30Finances.gross, net: finances.net, super: finances.totalSuper };
}

function earningsPath(shifts, date) {
  const days = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const daily = Array(days).fill(0);
  shifts.forEach((shift) => { daily[parseDate(shift.date).getDate() - 1] += shiftPay(shift); });
  let running = 0;
  const cumulative = daily.map((value) => (running += value));
  const max = Math.max(...cumulative, 1);
  const points = cumulative.map((value, index) => [index / Math.max(days - 1, 1) * 600, 110 - value / max * 95]);
  const line = `M ${points.map((point) => point.join(" ")).join(" L ")}`;
  return { line, fill: `${line} L 600 120 L 0 120 Z` };
}

function periodEarningsPath(shifts, start, end, height = 220, padding = 15) {
  const days = daysBetween(start, end) + 1;
  const daily = Array(days).fill(0);
  shifts.forEach((shift) => { daily[daysBetween(start, parseDate(shift.date))] += shiftPay(shift); });
  let running = 0;
  const cumulative = daily.map((value) => (running += value));
  const max = Math.max(...cumulative, 1);
  const points = cumulative.map((value, index) => [index / Math.max(days - 1, 1) * 600, height - padding - value / max * (height - padding * 2)]);
  return `M ${points.map((point) => point.join(" ")).join(" L ")}`;
}

function renderGoals(gross, hours) {
  if (!state.goals.length) return `<div class="card empty-state"><div>${icon("target")}<h3>No goals set</h3><p>Set a monthly earnings or hours target.</p><button class="primary-button" data-action="add-goal">Set first goal</button></div></div>`;
  return `<div class="card">${state.goals.map((goal) => {
    const actual = goal.type === "hours" ? hours : gross;
    const progress = Math.min(100, actual / Math.max(goal.target, 1) * 100);
    const actualLabel = goal.type === "hours" ? `${actual.toFixed(1)} h` : money(actual, 0);
    const targetLabel = goal.type === "hours" ? `${goal.target} h` : money(goal.target, 0);
    return `<div class="goal-row"><div class="goal-top"><div><strong>${esc(goal.name)}</strong><span>${actualLabel} of ${targetLabel}</span></div><button class="icon-button" data-action="delete-goal" data-id="${goal.id}" aria-label="Delete goal">${icon("trash")}</button></div><div class="progress" style="--progress:${progress}%"><span></span></div></div>`;
  }).join("")}</div>`;
}

function renderSchedule() {
  const gridStart = calendarStart(calendarMonth);
  const cells = Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
  const selectedShifts = shiftsForDate(selectedDate);
  const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return `${header("Schedule", "Plan and review")}
    <div class="month-switcher card"><button class="round-button" data-action="month-prev" aria-label="Previous month">${icon("back")}</button><strong>${monthLabel(calendarMonth)}</strong><button class="round-button" data-action="month-next" aria-label="Next month">${icon("chevron")}</button></div>
    <div class="calendar-weekdays">${weekdays.map((day) => `<span>${day}</span>`).join("")}</div>
    <div class="calendar-grid">${cells.map((date) => calendarCell(date)).join("")}</div>
    <section class="section"><div class="section-heading"><div><h2>${weekdayLabel(selectedDate)}, ${dateLabel(selectedDate, { day: "numeric", month: "long" })}</h2><p class="subtle">${selectedShifts.length} ${selectedShifts.length === 1 ? "shift" : "shifts"}</p></div><button class="round-button" data-action="add-shift" data-date="${selectedDate}">${icon("plus")}</button></div>${selectedShifts.length ? `<div class="card list">${selectedShifts.map(shiftRow).join("")}</div>` : emptyCard("calendar", "No shifts", "Plan a shift for this day.")}</section>`;
}

function calendarStart(month) {
  const day = month.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  return addDays(month, mondayOffset);
}

function calendarCell(date) {
  const iso = localISO(date);
  const dayShifts = shiftsForDate(iso);
  const isOutside = date.getMonth() !== calendarMonth.getMonth();
  const classes = ["calendar-day", isOutside ? "is-outside" : "", iso === selectedDate ? "is-selected" : "", iso === todayISO() ? "is-today" : ""].filter(Boolean).join(" ");
  return `<button class="${classes}" data-action="select-date" data-date="${iso}"><span class="day-number">${date.getDate()}</span><span class="day-dots">${dayShifts.slice(0, 4).map((shift) => `<i style="--dot-colour:${esc(shift.colour || state.settings.accent)}"></i>`).join("")}</span>${dayShifts.length ? `<span class="day-total">${money(sum(dayShifts, shiftPay), 0)}</span>` : ""}</button>`;
}

function renderEntries() {
  const monthShifts = shiftsForMonth(calendarMonth);
  const monthTransactions = transactionsForMonth(calendarMonth);
  const wageIncome = sum(monthShifts, shiftPay);
  const otherIncome = sum(monthTransactions.filter((item) => item.type === "income"), (item) => Number(item.amount));
  const expenses = sum(monthTransactions.filter((item) => item.type === "expense"), (item) => Number(item.amount));
  const income = wageIncome + otherIncome;
  const net = income - expenses;
  const share = income + expenses ? income / (income + expenses) * 100 : 50;
  return `${header("Entries", monthLabel(calendarMonth))}
    <div class="segmented">${["overview", "income", "expenses", "budgets"].map((tab) => `<button data-entry-tab="${tab}" class="${entryTab === tab ? "is-active" : ""}">${tab[0].toUpperCase() + tab.slice(1)}</button>`).join("")}</div>
    <section class="section"><div class="balance-card card"><div class="split-bar" style="--income-share:${share}%"><span></span></div><div class="balance-line" style="margin-top:20px"><div><span class="subtle">Income</span><h3 style="color:var(--positive)">${money(income)}</h3></div><div><span class="subtle">Expenses</span><h3 style="color:var(--negative)">${money(expenses)}</h3></div></div><p class="eyebrow">Net</p><div class="metric-big">${money(net)}</div></div></section>
    ${renderEntryTab(monthShifts, monthTransactions, { income, expenses, net })}`;
}

function renderEntryTab(monthShifts, transactions, totals) {
  if (entryTab === "budgets") return renderBudgets(totals.expenses);
  const shiftItems = monthShifts.map((shift) => ({ id: shift.id, date: shift.date, type: "shift", title: shift.title || "Shift", subtitle: `${shiftHours(shift).toFixed(1)} hours`, amount: shiftPay(shift), colour: shift.colour }));
  const transactionItems = transactions.map((item) => ({ ...item, subtitle: item.category || (item.type === "income" ? "Other income" : "Expense") }));
  let items = [...shiftItems, ...transactionItems].sort((a, b) => b.date.localeCompare(a.date));
  if (entryTab === "income") items = items.filter((item) => item.type === "shift" || item.type === "income");
  if (entryTab === "expenses") items = items.filter((item) => item.type === "expense");
  if (entryFilter !== "all") items = items.filter((item) => item.type === entryFilter);
  return `<section class="section"><div class="section-heading"><div><h2>${entryTab === "overview" ? "All entries" : entryTab[0].toUpperCase() + entryTab.slice(1)}</h2><p class="subtle">Shifts and manual records</p></div><button class="round-button" data-action="add-entry">${icon("plus")}</button></div>
    <div class="filter-row">${["all", "shift", "income", "expense"].map((filter) => `<button class="filter-chip ${entryFilter === filter ? "is-active" : ""}" data-entry-filter="${filter}">${filter[0].toUpperCase() + filter.slice(1)}</button>`).join("")}</div>
    ${items.length ? `<div class="card list">${items.map(entryRow).join("")}</div>` : emptyCard("receipt", "No entries yet", "Add a shift, income record, or expense.")}</section>`;
}

function entryRow(item) {
  const positive = item.type !== "expense";
  const action = item.type === "shift" ? "edit-shift" : "edit-entry";
  return `<button class="list-row" data-action="${action}" data-id="${item.id}"><span class="leading">${icon(item.type === "shift" ? "clock" : item.type === "expense" ? "receipt" : "money")}</span><span class="content"><strong>${esc(item.title)}</strong><span>${dateLabel(item.date, { day: "numeric", month: "short" })} / ${esc(item.subtitle || "")}</span></span><span class="trailing"><strong style="color:var(--${positive ? "positive" : "negative"})">${positive ? "+" : "-"}${money(item.amount)}</strong></span>${icon("chevron")}</button>`;
}

function renderBudgets(expenses) {
  const budgetTotal = sum(state.budgets, (budget) => Number(budget.amount));
  const used = budgetTotal ? Math.min(100, expenses / budgetTotal * 100) : 0;
  return `<section class="section"><div class="section-heading"><div><h2>Monthly budgets</h2><p class="subtle">Keep spending beside your earnings</p></div><button class="round-button" data-action="add-budget">${icon("plus")}</button></div>
    <div class="card card-pad"><div class="goal-top"><div><strong>${money(expenses)} spent</strong><span>of ${money(budgetTotal)} budgeted</span></div><strong>${used.toFixed(0)}%</strong></div><div class="progress" style="--progress:${used}%"><span></span></div></div>
    <div class="section">${state.budgets.length ? `<div class="card list">${state.budgets.map((budget) => `<button class="list-row" data-action="edit-budget" data-id="${budget.id}"><span class="leading">${icon("target")}</span><span class="content"><strong>${esc(budget.name)}</strong><span>Monthly category</span></span><span class="trailing"><strong>${money(budget.amount)}</strong></span>${icon("chevron")}</button>`).join("")}</div>` : emptyCard("target", "No budgets set", "Add optional monthly spending targets.")}</div></section>`;
}

function renderStatistics() {
  const range = statisticsRange();
  const shifts = shiftsForRange(range.start, range.end);
  const pay = periodPayBreakdown(shifts);
  const hours = pay.paidHours;
  const finances = financialSummary(pay.gross, range.days, pay.superable);
  const gross = finances.gross;
  const avgShift = shifts.length ? pay.gross / shifts.length : 0;
  const avgHourly = hours ? pay.gross / hours : 0;
  const previousShifts = shiftsForRange(range.previousStart, range.previousEnd);
  const previousPay = periodPayBreakdown(previousShifts);
  const previousGross = financialSummary(previousPay.gross, range.days, previousPay.superable).gross;
  const change = previousGross ? (gross - previousGross) / previousGross * 100 : 0;
  const path = periodEarningsPath(shifts, range.start, range.end);
  const highlights = statisticsHighlights(shifts);
  const score = performanceScore(shifts, gross, hours);
  const netRatio = gross ? finances.net / gross * 100 : 0;
  return `${header("Statistics", range.label)}
    <div class="segmented statistics-period-toggle"><button data-stat-period="fortnight" class="${statisticsPeriod === "fortnight" ? "is-active" : ""}">Fortnight</button><button data-stat-period="month" class="${statisticsPeriod === "month" ? "is-active" : ""}">Month</button></div>
    <div class="month-switcher card"><button class="round-button" data-action="stats-prev" aria-label="Previous ${statisticsPeriod}">${icon("back")}</button><strong>${range.label}</strong><button class="round-button" data-action="stats-next" aria-label="Next ${statisticsPeriod}">${icon("chevron")}</button></div>
    <section class="card chart-card"><div class="section-heading"><div><h2>Income</h2><p class="subtle">Compared with the ${range.comparison}</p></div><span class="pill">${change >= 0 ? "+" : ""}${change.toFixed(0)}%</span></div><div class="metric-big">${money(gross, 0)}</div><svg class="line-chart" viewBox="0 0 600 220" preserveAspectRatio="none"><path class="grid" d="M0 55H600M0 110H600M0 165H600M0 215H600"/><path d="${path}"/></svg></section>
    <section class="section"><div class="section-heading"><div><h2>Key metrics</h2><p class="subtle">Everything is available offline</p></div></div><div class="metric-strip">
      ${metricCard("Gross available", money(gross), "Before deductions", "money")}
      ${metricCard("Average hourly wage", money(avgHourly), "Gross per hour", "clock")}
      ${metricCard("Work hours", `${hours.toFixed(1)} h`, `${shifts.length} shifts`, "clock")}
      ${metricCard("Average per shift", money(avgShift), "Gross per shift", "chart")}
      ${metricCard("Estimated take-home", money(finances.net), "After sacrifice and estimated tax", "check")}
      ${metricCard("Salary sacrifice", money(finances.sacrifice), state.settings.salarySacrificeEnabled ? `Directed to ${state.settings.salarySacrificeDestination === "super" ? "super" : "other benefit"}` : "Not enabled", "briefcase")}
      ${metricCard("Estimated super", money(finances.totalSuper), state.settings.salarySacrificeEnabled && state.settings.salarySacrificeDestination === "super" ? "Employer super plus sacrifice" : `${state.settings.superRate}% employer super`, "briefcase")}
    </div></section>
    <section class="section card card-pad"><div class="section-heading"><div><h2>${statisticsPeriod === "fortnight" ? "Fortnight overview" : "Weekly overview"}</h2><p class="subtle">Earnings by day and week</p></div></div>${renderHeatmap(shifts, range)}</section>
    <section class="section card card-pad"><div class="section-heading"><div><h2>Statistics highlights</h2><p class="subtle">Focused on what matters</p></div></div><div class="stat-grid">
      ${statTile("Top weekday", highlights.weekday)}${statTile("Top shift", highlights.shift)}${statTile("Top location", highlights.location)}${statTile("Premiums share", highlights.premiumShare)}${statTile("Take-home ratio", `${netRatio.toFixed(0)}%`)}${statTile("Average shift", shifts.length ? `${(hours / shifts.length).toFixed(1)} h` : "No data")}
    </div></section>
    <section class="section score-card card"><div><p class="eyebrow">Performance score</p><div class="metric-big">${score}<small>/100</small></div><p class="subtle">Based on consistency, recorded hours, and progress.</p></div><div class="score-ring" style="--score:${score}%" data-score="${score}"></div></section>`;
}

function metricCard(title, value, copy, iconName) { return `<article class="metric-card card"><span class="pill">${icon(iconName)} Included</span><div class="metric-big" style="font-size:40px;margin-top:22px">${value}</div><h3>${esc(title)}</h3><p class="subtle">${esc(copy)}</p></article>`; }
function statTile(title, value) { return `<article class="stat-card" style="background:var(--surface-muted);border-radius:18px"><span>${esc(title)}</span><strong>${esc(value || "No data")}</strong></article>`; }

function renderHeatmap(shifts, range) {
  const first = statisticsPeriod === "month" ? calendarStart(range.start) : range.start;
  const weekCount = statisticsPeriod === "month" ? 6 : 2;
  const weeks = Array.from({ length: weekCount }, (_, week) => Array.from({ length: 7 }, (_, day) => addDays(first, week * 7 + day)));
  const amountForDate = (date) => sum(shifts.filter((shift) => shift.date === localISO(date)), shiftPay);
  const max = Math.max(...weeks.flat().map(amountForDate), 1);
  const weekdayHeadings = weeks[0].map((date) => new Intl.DateTimeFormat(state.settings.locale, { weekday: "short" }).format(date).slice(0, 2));
  return `<div class="heatmap"><span></span>${weekdayHeadings.map((day) => `<span class="label">${day}</span>`).join("")}${weeks.map((week, index) => `<span class="label">W${index + 1}</span>${week.map((date) => { const amount = amountForDate(date); const level = amount ? .15 + amount / max * .85 : .05; return `<span class="heat-cell" title="${dateLabel(localISO(date))}: ${money(amount)}" style="--level:${level}"></span>`; }).join("")}`).join("")}</div>`;
}

function statisticsHighlights(shifts) {
  if (!shifts.length) return { weekday: "No data", shift: "No data", location: "No data", premiumShare: "0%" };
  const byWeekday = {}, byTitle = {}, byLocation = {};
  let premiums = 0;
  shifts.forEach((shift) => {
    const pay = shiftPay(shift);
    const day = weekdayLabel(shift.date);
    byWeekday[day] = (byWeekday[day] || 0) + pay;
    byTitle[shift.title || "Shift"] = (byTitle[shift.title || "Shift"] || 0) + pay;
    if (shift.location) byLocation[shift.location] = (byLocation[shift.location] || 0) + pay;
    premiums += Math.max(0, pay - shiftHours(shift) * Number(shift.wage));
  });
  const top = (object) => Object.entries(object).sort((a, b) => b[1] - a[1])[0]?.[0] || "No data";
  return { weekday: top(byWeekday), shift: top(byTitle), location: top(byLocation), premiumShare: `${(premiums / Math.max(sum(shifts, shiftPay), 1) * 100).toFixed(0)}%` };
}

function performanceScore(shifts, gross, hours) {
  if (!shifts.length) return 0;
  const consistency = Math.min(40, new Set(shifts.map((shift) => shift.date)).size * 5);
  const hoursScore = Math.min(35, hours / 80 * 35);
  const earningsScore = Math.min(25, gross / 4000 * 25);
  return Math.round(consistency + hoursScore + earningsScore);
}

function renderSettings() {
  return `${header("Settings", "Private and on-device")}
    <section><div class="section-heading"><div><h2>Profile and pay</h2><p class="subtle">Australian defaults, fully adjustable</p></div></div><div class="card settings-group">
      ${settingInput("Your name", "Used only for the greeting", "name", state.settings.name, "text")}
      ${settingInput("Base hourly rate", "Use extra decimals when payroll displays a rounded rate", "hourlyRate", state.settings.hourlyRate, "number", "0.0001")}
      ${settingSelect("PAYG estimate", "Percentage or a known fortnightly withholding", "taxMethod", state.settings.taxMethod, [{ value: "percent", label: "Percentage" }, { value: "fixed", label: "Fixed / fortnight" }])}
      ${state.settings.taxMethod === "fixed" ? settingInput("Fixed PAYG", "Tax withheld on a normal fortnightly payslip", "fixedFortnightTax", state.settings.fixedFortnightTax, "number", "0.01", "A$") : settingInput("Estimated tax", "Simple planning percentage", "taxRate", state.settings.taxRate, "number", "0.1", "%")}
      ${settingInput("Super guarantee", "Default set to 12%", "superRate", state.settings.superRate, "number", "0.1", "%")}
      ${settingInput("Standard fortnight", "Your normal paid hours per pay cycle", "standardFortnightHours", state.settings.standardFortnightHours, "number", "0.1", "h")}
      ${settingInput("Taxable allowance", "Recurring taxable allowance each fortnight", "fortnightTaxableAllowance", state.settings.fortnightTaxableAllowance, "number", "0.01", "A$")}
      ${settingInput("Fortnight starts", "First day of your employer pay cycle", "fortnightAnchor", state.settings.fortnightAnchor || localISO(currentMonday()), "date")}
      ${settingInput("Default unpaid break", "Used for new shifts", "defaultBreak", state.settings.defaultBreak, "number", "5", "min")}
    </div></section>
    <section class="section"><div class="section-heading"><div><h2>Salary sacrifice</h2><p class="subtle">Optional pre-tax contribution or employer benefit</p></div></div><div class="card settings-group">
      ${settingToggle("Use salary sacrifice", "Include it in take-home and tax estimates", "salarySacrificeEnabled", state.settings.salarySacrificeEnabled)}
      ${settingSelect("Calculation", "Choose how your amount is claimed", "salarySacrificeType", state.settings.salarySacrificeType, [{ value: "fortnightly", label: "A$ / fortnight" }, { value: "percent", label: "% of gross" }])}
      ${settingInput("Sacrifice amount", state.settings.salarySacrificeType === "percent" ? "Percentage of gross earnings" : "Fixed amount each fortnight", "salarySacrificeValue", state.settings.salarySacrificeValue, "number", "0.01", state.settings.salarySacrificeType === "percent" ? "%" : "A$")}
      ${settingSelect("Destination", "Controls whether it adds to super totals", "salarySacrificeDestination", state.settings.salarySacrificeDestination, [{ value: "super", label: "Super" }, { value: "other", label: "Other benefit" }])}
    </div><div class="notice" style="margin-top:12px">${icon("info")}<span>Salary sacrifice is deducted before the app estimates tax. Confirm the arrangement and tax treatment with your employer or adviser.</span></div></section>
    <section class="section"><div class="section-heading"><div><h2>Premium calculations</h2><p class="subtle">Match these to your award or agreement</p></div></div><div class="card settings-group">
      ${settingToggle("Calculate premiums", "Apply multipliers to new estimates", "premiumsEnabled", state.settings.premiumsEnabled)}
      ${settingToggle("Calculate overtime per shift", "Enable only when your award or agreement uses a daily threshold", "overtimeEnabled", state.settings.overtimeEnabled)}
      ${settingInput("Saturday multiplier", "Example: 1.25x", "saturdayMultiplier", state.settings.saturdayMultiplier, "number", "0.05", "x")}
      ${settingInput("Sunday multiplier", "Example: 1.5x", "sundayMultiplier", state.settings.sundayMultiplier, "number", "0.05", "x")}
      ${settingInput("Public holiday", "Example: 2.25x", "publicHolidayMultiplier", state.settings.publicHolidayMultiplier, "number", "0.05", "x")}
      ${settingInput("Evening multiplier", `Starts at ${timeLabel(state.settings.eveningStart)}`, "eveningMultiplier", state.settings.eveningMultiplier, "number", "0.05", "x")}
      ${settingInput("Evening starts", "Late shift threshold", "eveningStart", state.settings.eveningStart, "time")}
      ${settingInput("Overtime begins", "Hours in one shift", "overtimeAfter", state.settings.overtimeAfter, "number", "0.5", "h")}
      ${settingInput("Overtime multiplier", "First overtime tier", "overtimeMultiplier", state.settings.overtimeMultiplier, "number", "0.05", "x")}
      ${settingInput("Double time begins", "Hours in one shift", "doubleAfter", state.settings.doubleAfter, "number", "0.5", "h")}
      ${settingInput("Double time multiplier", "Second overtime tier", "doubleMultiplier", state.settings.doubleMultiplier, "number", "0.05", "x")}
    </div><div class="notice" style="margin-top:12px">${icon("info")}<span>Penalty and overtime rules depend on your Australian award, enterprise agreement, and employment type. ShiftLog provides estimates and keeps every rate editable.</span></div></section>
    <section class="section"><div class="section-heading"><div><h2>Appearance</h2><p class="subtle">Theme, accent, and background</p></div></div><div class="card appearance-card"><div class="appearance-top"><div><strong>Dark mode</strong><small>Light or dark appearance</small></div><input class="toggle" type="checkbox" data-setting="theme" ${state.settings.theme === "dark" ? "checked" : ""}></div><div class="theme-grid compact-theme-grid">${colours.map((colour) => `<button class="theme-swatch ${state.settings.accent === colour ? "is-active" : ""}" style="--swatch:${colour}" data-action="set-accent" data-colour="${colour}" aria-label="Use ${colour}"></button>`).join("")}</div><div class="compact-actions"><button class="secondary-button" data-action="choose-background">${state.settings.background === "none" ? "Add background" : "Change background"}</button>${state.settings.background !== "none" ? `<button class="secondary-button danger" data-action="remove-background">Remove</button>` : ""}</div></div></section>
    <section class="section"><div class="section-heading"><div><h2>Shift templates</h2><p class="subtle">Reusable titles, hours, breaks, and colours</p></div></div><div class="card list">${state.templates.map((template) => `<div class="list-row"><span class="status-dot" style="--item-colour:${template.colour}"></span><span class="content"><strong>${esc(template.name)}</strong><span>${timeLabel(template.start)} - ${timeLabel(template.end)} / ${template.breakMinutes} min break</span></span><button class="icon-button" data-action="delete-template" data-id="${template.id}">${icon("trash")}</button></div>`).join("")}<button class="list-row" data-action="add-shift"><span class="leading">${icon("plus")}</span><span class="content"><strong>Create a template</strong><span>Open a shift and choose Save as template</span></span></button></div></section>
    <section class="section"><div class="section-heading"><div><h2>Backup and export</h2><p class="subtle">Your data never needs an account</p></div></div><div class="card settings-group">
      ${actionSetting("Download backup", "All app data as JSON", "download-backup", "download")}
      ${actionSetting("Restore backup", "Import a ShiftLog JSON file", "restore-backup", "upload")}
      ${actionSetting("Export shifts", "CSV for spreadsheets or records", "export-csv", "download")}
      ${actionSetting("Install on iPhone", "Safari: Share, then Add to Home Screen", "install-help", "home")}
      ${actionSetting("Erase all data", "Permanently clear this device", "clear-data", "trash", true)}
    </div></section>
    <section class="section notice">${icon("info")}<span>ShiftLog works without a server after the first load. Backups are important because Safari data can be removed if website data is cleared.</span></section>`;
}

function settingInput(title, copy, key, value, type, step = "", suffix = "") {
  return `<div class="settings-row"><div class="content"><label for="setting-${key}">${esc(title)}</label><small>${esc(copy)}</small></div><div class="setting-control"><input id="setting-${key}" data-setting="${key}" type="${type}" value="${esc(value)}" ${step ? `step="${step}"` : ""}>${suffix ? `<span class="setting-suffix">${suffix}</span>` : `<span class="setting-suffix" aria-hidden="true"></span>`}</div></div>`;
}
function settingSelect(title, copy, key, value, options) {
  return `<div class="settings-row"><div class="content"><label for="setting-${key}">${esc(title)}</label><small>${esc(copy)}</small></div><div class="setting-control setting-select"><select id="setting-${key}" data-setting="${key}">${options.map((option) => `<option value="${option.value}" ${value === option.value ? "selected" : ""}>${esc(option.label)}</option>`).join("")}</select></div></div>`;
}
function settingToggle(title, copy, key, checked) { return `<div class="settings-row"><div class="content"><strong>${esc(title)}</strong><small>${esc(copy)}</small></div><input class="toggle" data-setting="${key}" type="checkbox" ${checked ? "checked" : ""}></div>`; }
function actionSetting(title, copy, action, iconName, danger = false) { return `<button class="list-row ${danger ? "danger" : ""}" data-action="${action}"><span class="leading">${icon(iconName)}</span><span class="content"><strong>${esc(title)}</strong><span>${esc(copy)}</span></span>${icon("chevron")}</button>`; }

function openShift(id = null, date = selectedDate || todayISO()) {
  const existing = state.shifts.find((shift) => shift.id === id);
  const shift = existing || { id: "", title: "Shift", location: "", date, start: "09:00", end: "17:00", breakMinutes: state.settings.defaultBreak, paidHours: 0, wage: state.settings.hourlyRate, premiums: state.settings.premiumsEnabled, publicHoliday: false, notes: "", colour: state.settings.accent };
  shiftDialog.innerHTML = `<form id="shiftForm" class="sheet-content"><div class="sheet-header"><button type="button" data-action="close-dialog">Cancel</button><h2>${existing ? "Edit shift" : "New shift"}</h2><button type="button" data-action="save-shift">${icon("check")} Save</button></div>
    <div class="estimate-card card"><div><span class="subtle">Estimated earnings</span><strong id="shiftEstimate">${money(shiftPay(shift))}</strong></div><div><span class="pill" id="shiftHours">${shiftHours(shift).toFixed(1)} h</span><span class="pill" style="margin-top:7px">${shift.breakMinutes} min break</span></div></div>
    <input type="hidden" name="id" value="${esc(shift.id)}">
    <section class="form-section"><h3>${icon("briefcase")} Title and location</h3><div class="form-card card"><label class="field"><span>Title</span><input name="title" value="${esc(shift.title)}" required></label><label class="field"><span>Location (optional)</span><input name="location" value="${esc(shift.location)}"></label><span class="field"><span>Colour</span><span class="colour-row">${colours.map((colour) => `<button type="button" class="colour-choice ${shift.colour === colour ? "is-active" : ""}" data-action="choose-shift-colour" data-colour="${colour}" style="--choice:${colour}"></button>`).join("")}</span><input type="hidden" name="colour" value="${esc(shift.colour)}"></span></div></section>
    <section class="form-section"><h3>${icon("calendar")} Date</h3><div class="form-card card"><label class="field"><span>Shift date</span><input name="date" type="date" value="${shift.date}" required></label><div class="quick-choice-grid date-choices"><button type="button" class="template-button" data-action="set-shift-date" data-offset="0">Today</button><button type="button" class="template-button" data-action="set-shift-date" data-offset="1">Tomorrow</button><button type="button" class="template-button" data-action="set-shift-date" data-offset="2">Day after tomorrow</button></div></div></section>
    ${existing ? "" : `<section class="form-section"><h3>${icon("calendar")} Batch add</h3><div class="form-card card"><label class="field"><span>Repeat this shift</span><select name="repeat"><option value="once">This day only</option><option value="weekdays-fortnight">Weekdays for 2 weeks</option><option value="daily-week">Every day for 1 week</option><option value="weekdays-month">Weekdays for 4 weeks</option><option value="weekly-month">Same weekday for 4 weeks</option></select></label><div class="notice batch-note">${icon("info")}<span id="batchSummary">One shift will be added.</span></div></div></section>`}
    <section class="form-section"><h3>${icon("clock")} Working time</h3><div class="form-card card"><div class="form-grid"><label class="field"><span>Start</span><input name="start" type="time" value="${shift.start}" required></label><label class="field"><span>End</span><input name="end" type="time" value="${shift.end}" required></label></div><label class="field"><span>Unpaid break (minutes)</span><input name="breakMinutes" type="number" min="0" step="1" value="${shift.breakMinutes}"></label><div class="quick-choice-grid break-choices">${[0, 15, 30, 45, 60].map((minutes) => `<button type="button" class="template-button" data-action="set-break" data-minutes="${minutes}">${minutes ? `${minutes} min` : "None"}</button>`).join("")}</div><label class="field payroll-hours-field"><span>Paid hours override (optional)</span><input name="paidHours" type="number" min="0" step="0.01" value="${Number(shift.paidHours) > 0 ? shift.paidHours : ""}" placeholder="Calculated from times above"><small>Use the paid hours shown by payroll when they differ from roster times.</small></label></div></section>
    <section class="form-section"><h3>${icon("money")} Pay estimate</h3><div class="form-card card"><label class="field"><span>Hourly wage (A$)</span><input name="wage" type="number" min="0" step="0.0001" value="${shift.wage}"><small>Payroll may calculate with more decimals than it prints on the payslip.</small></label><div class="shift-toggle-row"><div class="content"><strong>Calculate premiums</strong><small>Weekend, evening, public holiday, and overtime</small></div><input class="toggle" name="premiums" type="checkbox" ${shift.premiums ? "checked" : ""}></div><div class="shift-toggle-row"><div class="content"><strong>Public holiday</strong><small>Use your configured public holiday multiplier</small></div><input class="toggle" name="publicHoliday" type="checkbox" ${shift.publicHoliday ? "checked" : ""}></div></div></section>
    <section class="form-section"><h3>${icon("receipt")} Notes</h3><div class="form-card card"><label class="field"><span>Additional info (optional)</span><textarea name="notes">${esc(shift.notes)}</textarea></label></div></section>
    <section class="form-section"><h3>${icon("calendar")} Templates</h3><div class="form-card card"><div class="template-row">${state.templates.map((template) => `<button type="button" class="template-button" data-action="apply-template" data-id="${template.id}">${esc(template.name)}</button>`).join("")}</div><div class="action-row"><button type="button" class="secondary-button" data-action="save-template">Save as template</button>${existing ? `<button type="button" class="danger-button" data-action="delete-shift" data-id="${existing.id}">Delete</button>` : ""}</div></div></section>
  </form>`;
  if (!shiftDialog.open) shiftDialog.showModal();
  updateShiftEstimate();
}

function shiftFromForm() {
  const form = document.querySelector("#shiftForm");
  const data = new FormData(form);
  return { id: data.get("id") || uid("shift"), title: data.get("title").trim() || "Shift", location: data.get("location").trim(), date: data.get("date"), start: data.get("start"), end: data.get("end"), breakMinutes: Number(data.get("breakMinutes") || 0), paidHours: Number(data.get("paidHours") || 0), wage: Number(data.get("wage") || state.settings.hourlyRate), premiums: data.get("premiums") === "on", publicHoliday: data.get("publicHoliday") === "on", notes: data.get("notes").trim(), colour: data.get("colour") || state.settings.accent };
}

function batchDates(startDate, repeat) {
  const start = parseDate(startDate);
  if (repeat === "daily-week") return Array.from({ length: 7 }, (_, index) => localISO(addDays(start, index)));
  if (repeat === "weekly-month") return Array.from({ length: 4 }, (_, index) => localISO(addDays(start, index * 7)));
  if (repeat === "weekdays-fortnight") {
    return Array.from({ length: 14 }, (_, index) => addDays(start, index))
      .filter((date) => ![0, 6].includes(date.getDay()))
      .map(localISO);
  }
  if (repeat === "weekdays-month") {
    return Array.from({ length: 28 }, (_, index) => addDays(start, index))
      .filter((date) => ![0, 6].includes(date.getDay()))
      .map(localISO);
  }
  return [startDate];
}

function updateShiftEstimate() {
  const form = document.querySelector("#shiftForm");
  if (!form) return;
  const shift = shiftFromForm();
  const repeat = form.elements.repeat?.value || "once";
  const dates = batchDates(shift.date, repeat);
  const total = sum(dates, (date) => shiftPay({ ...shift, date }));
  const estimate = document.querySelector("#shiftEstimate");
  const hours = document.querySelector("#shiftHours");
  const batchSummary = document.querySelector("#batchSummary");
  if (estimate) estimate.textContent = money(total);
  if (hours) hours.textContent = dates.length > 1 ? `${dates.length} shifts` : `${shiftHours(shift).toFixed(1)} h`;
  if (batchSummary) batchSummary.textContent = dates.length === 1
    ? "One shift will be added."
    : `${dates.length} shifts will be added from ${dateLabel(dates[0], { day: "numeric", month: "short" })} to ${dateLabel(dates[dates.length - 1], { day: "numeric", month: "short" })}.`;
}

function openEntry(id = null, forcedType = null) {
  const existing = state.transactions.find((entry) => entry.id === id);
  const entry = existing || { id: "", type: forcedType || (entryTab === "expenses" ? "expense" : "income"), title: "", category: "", date: todayISO(), amount: "" };
  entryDialog.innerHTML = `<form id="entryForm" class="sheet-content"><div class="sheet-header"><button type="button" data-action="close-dialog">Cancel</button><h2>${existing ? "Edit entry" : "New entry"}</h2><button type="button" data-action="save-entry">Save</button></div><div class="form-card card"><input type="hidden" name="id" value="${esc(entry.id)}"><label class="field"><span>Type</span><select name="type"><option value="income" ${entry.type === "income" ? "selected" : ""}>Income</option><option value="expense" ${entry.type === "expense" ? "selected" : ""}>Expense</option></select></label><label class="field"><span>Title</span><input name="title" value="${esc(entry.title)}" required></label><label class="field"><span>Category</span><input name="category" value="${esc(entry.category)}" placeholder="Travel, allowance, meals..."></label><label class="field"><span>Date</span><input name="date" type="date" value="${entry.date}" required></label><label class="field"><span>Amount (A$)</span><input name="amount" type="number" min="0" step="0.01" value="${entry.amount}" required></label>${existing ? `<button class="danger-button" type="button" data-action="delete-entry" data-id="${entry.id}">Delete entry</button>` : ""}</div></form>`;
  entryDialog.showModal();
}

function openBudget(id = null) {
  const existing = state.budgets.find((budget) => budget.id === id);
  const budget = existing || { id: "", name: "", amount: "" };
  entryDialog.innerHTML = `<form id="budgetForm" class="sheet-content"><div class="sheet-header"><button type="button" data-action="close-dialog">Cancel</button><h2>${existing ? "Edit budget" : "New budget"}</h2><button type="button" data-action="save-budget">Save</button></div><div class="form-card card"><input type="hidden" name="id" value="${esc(budget.id)}"><label class="field"><span>Budget name</span><input name="name" value="${esc(budget.name)}" placeholder="Meals, travel, work costs" required></label><label class="field"><span>Monthly amount (A$)</span><input name="amount" type="number" min="0" step="0.01" value="${budget.amount}" required></label>${existing ? `<button class="danger-button" type="button" data-action="delete-budget" data-id="${budget.id}">Delete budget</button>` : ""}</div></form>`;
  entryDialog.showModal();
}

function openGoal() {
  goalDialog.innerHTML = `<form id="goalForm" class="sheet-content"><div class="sheet-header"><button type="button" data-action="close-dialog">Cancel</button><h2>New goal</h2><button type="button" data-action="save-goal">Save</button></div><div class="form-card card"><label class="field"><span>Goal name</span><input name="name" placeholder="Monthly earnings" required></label><label class="field"><span>Goal type</span><select name="type"><option value="earnings">Earnings</option><option value="hours">Hours</option></select></label><label class="field"><span>Monthly target</span><input name="target" type="number" min="1" step="1" required></label></div></form>`;
  goalDialog.showModal();
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("is-visible");
  toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2400);
}

function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function saveShiftForm() {
  const form = document.querySelector("#shiftForm");
  if (!form.reportValidity()) return;
  const shift = shiftFromForm();
  const existingIndex = state.shifts.findIndex((item) => item.id === shift.id);
  if (existingIndex >= 0) {
    state.shifts[existingIndex] = shift;
  } else {
    const dates = batchDates(shift.date, form.elements.repeat?.value || "once");
    dates.forEach((date, index) => state.shifts.push({ ...shift, id: index === 0 ? shift.id : uid("shift"), date }));
  }
  saveState();
  selectedDate = shift.date;
  calendarMonth = startOfMonth(parseDate(shift.date));
  shiftDialog.close();
  render();
  showToast("Shift saved");
}

function saveEntryForm() {
  const form = document.querySelector("#entryForm");
  if (!form.reportValidity()) return;
  const data = new FormData(form);
  const entry = { id: data.get("id") || uid("entry"), type: data.get("type"), title: data.get("title").trim(), category: data.get("category").trim(), date: data.get("date"), amount: Number(data.get("amount")) };
  const index = state.transactions.findIndex((item) => item.id === entry.id);
  if (index >= 0) state.transactions[index] = entry; else state.transactions.push(entry);
  saveState(); entryDialog.close(); render(); showToast("Entry saved");
}

function saveBudgetForm() {
  const form = document.querySelector("#budgetForm");
  if (!form.reportValidity()) return;
  const data = new FormData(form);
  const budget = { id: data.get("id") || uid("budget"), name: data.get("name").trim(), amount: Number(data.get("amount")) };
  const index = state.budgets.findIndex((item) => item.id === budget.id);
  if (index >= 0) state.budgets[index] = budget; else state.budgets.push(budget);
  saveState(); entryDialog.close(); render(); showToast("Budget saved");
}

function saveGoalForm() {
  const form = document.querySelector("#goalForm");
  if (!form.reportValidity()) return;
  const data = new FormData(form);
  state.goals.push({ id: uid("goal"), name: data.get("name").trim(), type: data.get("type"), target: Number(data.get("target")) });
  saveState(); goalDialog.close(); render(); showToast("Goal added");
}

function exportCsv() {
  const rows = [["Date", "Title", "Location", "Start", "End", "Break minutes", "Paid hours override", "Calculated paid hours", "Hourly rate AUD", "Gross estimate AUD", "Notes"]];
  state.shifts.slice().sort((a, b) => a.date.localeCompare(b.date)).forEach((shift) => rows.push([shift.date, shift.title, shift.location, shift.start, shift.end, shift.breakMinutes, shift.paidHours || "", shiftHours(shift).toFixed(2), shift.wage, shiftPay(shift).toFixed(2), shift.notes]));
  const csv = rows.map((row) => row.map((cell) => `"${String(cell ?? "").replaceAll('"', '""')}"`).join(",")).join("\n");
  download(`shiftlog-shifts-${todayISO()}.csv`, csv, "text/csv;charset=utf-8");
}

document.addEventListener("click", (event) => {
  const nav = event.target.closest("[data-view]");
  if (nav) { view = nav.dataset.view; window.scrollTo({ top: 0, behavior: "smooth" }); render(); return; }
  const actionTarget = event.target.closest("[data-action]");
  if (!actionTarget) return;
  const { action, id, date, colour } = actionTarget.dataset;
  if (action === "add-shift") openShift(null, date || selectedDate || todayISO());
  if (action === "edit-shift") openShift(id);
  if (action === "save-shift") saveShiftForm();
  if (action === "save-entry") saveEntryForm();
  if (action === "save-budget") saveBudgetForm();
  if (action === "save-goal") saveGoalForm();
  if (action === "close-dialog") actionTarget.closest("dialog").close();
  if (action === "month-prev" || action === "month-next") { calendarMonth = addMonths(calendarMonth, action === "month-prev" ? -1 : 1); selectedDate = localISO(calendarMonth); render(); }
  if (action === "stats-prev" || action === "stats-next") { const direction = action === "stats-prev" ? -1 : 1; statisticsAnchor = statisticsPeriod === "month" ? addMonths(statisticsAnchor, direction) : addDays(statisticsAnchor, direction * 14); render(); }
  if (action === "select-date") { selectedDate = actionTarget.dataset.date; render(); }
  if (action === "add-entry") openEntry();
  if (action === "edit-entry") openEntry(id);
  if (action === "add-budget") openBudget();
  if (action === "edit-budget") openBudget(id);
  if (action === "add-goal") openGoal();
  if (action === "delete-goal") { state.goals = state.goals.filter((goal) => goal.id !== id); saveState(); render(); }
  if (action === "choose-shift-colour") { const form = document.querySelector("#shiftForm"); form.elements.colour.value = colour; form.querySelectorAll(".colour-choice").forEach((button) => button.classList.toggle("is-active", button.dataset.colour === colour)); }
  if (action === "set-break") { document.querySelector("#shiftForm").elements.breakMinutes.value = actionTarget.dataset.minutes; updateShiftEstimate(); }
  if (action === "set-shift-date") { document.querySelector("#shiftForm").elements.date.value = localISO(addDays(new Date(), Number(actionTarget.dataset.offset))); updateShiftEstimate(); }
  if (action === "apply-template") { const template = state.templates.find((item) => item.id === id); const form = document.querySelector("#shiftForm"); if (template) Object.entries(template).forEach(([key, value]) => { if (!["id", "name"].includes(key) && form.elements[key]) form.elements[key].value = value; }); form.querySelectorAll(".colour-choice").forEach((button) => button.classList.toggle("is-active", button.dataset.colour === template.colour)); updateShiftEstimate(); }
  if (action === "save-template") { const shift = shiftFromForm(); const name = shift.title || "Shift template"; state.templates.push({ id: uid("template"), name, title: shift.title, location: shift.location, start: shift.start, end: shift.end, breakMinutes: shift.breakMinutes, paidHours: shift.paidHours, colour: shift.colour }); saveState(); showToast("Template saved"); }
  if (action === "delete-template") { state.templates = state.templates.filter((template) => template.id !== id); saveState(); render(); }
  if (action === "delete-shift") { state.shifts = state.shifts.filter((shift) => shift.id !== id); saveState(); shiftDialog.close(); render(); showToast("Shift deleted"); }
  if (action === "delete-entry") { state.transactions = state.transactions.filter((entry) => entry.id !== id); saveState(); entryDialog.close(); render(); }
  if (action === "delete-budget") { state.budgets = state.budgets.filter((budget) => budget.id !== id); saveState(); entryDialog.close(); render(); }
  if (action === "set-accent") { state.settings.accent = colour; saveState(); render(); }
  if (action === "choose-background") document.querySelector("#backgroundInput").click();
  if (action === "remove-background") { state.settings.background = "none"; saveState(); render(); }
  if (action === "download-backup") download(`shiftlog-backup-${todayISO()}.json`, JSON.stringify(state, null, 2), "application/json");
  if (action === "restore-backup") document.querySelector("#restoreInput").click();
  if (action === "export-csv") exportCsv();
  if (action === "install-help") alert("On iPhone, open ShiftLog in Safari, tap the Share button, then choose Add to Home Screen. Open it once online so the offline files can be saved.");
  if (action === "clear-data" && confirm("Erase every shift, entry, goal, budget, and setting from this device? This cannot be undone.")) { state = structuredClone(defaultState); saveState(); applyAppearance(); render(); showToast("All data erased"); }
});

document.addEventListener("click", (event) => {
  const tab = event.target.closest("[data-entry-tab]");
  if (tab) { entryTab = tab.dataset.entryTab; render(); }
  const filter = event.target.closest("[data-entry-filter]");
  if (filter) { entryFilter = filter.dataset.entryFilter; render(); }
  const period = event.target.closest("[data-stat-period]");
  if (period) { statisticsPeriod = period.dataset.statPeriod; statisticsAnchor = new Date(); render(); }
});

document.addEventListener("change", (event) => {
  const input = event.target.closest("[data-setting]");
  if (!input) return;
  const key = input.dataset.setting;
  if (key === "theme") state.settings.theme = input.checked ? "dark" : "light";
  else if (input.type === "checkbox") state.settings[key] = input.checked;
  else if (input.type === "number") state.settings[key] = Number(input.value);
  else state.settings[key] = input.value;
  saveState(); applyAppearance(); render();
});

document.addEventListener("input", (event) => {
  const input = event.target.closest("[data-setting]");
  if (!input || input.type === "checkbox" || input.tagName === "SELECT") return;
  state.settings[input.dataset.setting] = input.type === "number" ? Number(input.value) : input.value;
  saveState();
});

shiftDialog.addEventListener("input", updateShiftEstimate);
shiftDialog.addEventListener("change", updateShiftEstimate);

document.addEventListener("submit", (event) => {
  event.preventDefault();
  if (event.target.id === "shiftForm") saveShiftForm();
  if (event.target.id === "entryForm") saveEntryForm();
  if (event.target.id === "budgetForm") saveBudgetForm();
  if (event.target.id === "goalForm") saveGoalForm();
});

quickAdd.addEventListener("click", () => view === "entries" ? openEntry() : openShift(null, selectedDate || todayISO()));

document.querySelector("#restoreInput").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const restored = JSON.parse(await file.text());
    if (!restored.settings || !Array.isArray(restored.shifts)) throw new Error("Invalid backup");
    state = { ...structuredClone(defaultState), ...restored, settings: { ...defaultState.settings, ...restored.settings } };
    saveState(); applyAppearance(); render(); showToast("Backup restored");
  } catch { alert("That file is not a valid ShiftLog backup."); }
  event.target.value = "";
});

document.querySelector("#backgroundInput").addEventListener("change", (event) => {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) { alert("Please choose an image smaller than 2 MB so it can stay safely on-device."); return; }
  const reader = new FileReader();
  reader.onload = () => { state.settings.background = reader.result; saveState(); applyAppearance(); render(); showToast("Background updated"); };
  reader.readAsDataURL(file);
  event.target.value = "";
});

if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js"));
applyAppearance();
render();
