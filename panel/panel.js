(function () {
"use strict";

var API = "https://pnfkhselzunpogusteyn.supabase.co/functions/v1/scrollfee-admin";
var STORE = "sf_admin";   // sessionStorage: {t: token, exp: seconds}; the tab forgets it when closed
var STEP = 100;           // rows added per "Pokaż więcej"

var $ = function (id) { return document.getElementById(id); };
var rows = [], list = [], shown = STEP, total = 0;

/* Visitors type the e-mail, phone and ?ref= source, so every value goes in with textContent, never innerHTML. */
function el(tag, cls, text) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function plural(n, one, few, many) {
  var m10 = n % 10, m100 = n % 100;
  return n === 1 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
}
function zapisow(n) { return n + " " + plural(n, "zapis", "zapisy", "zapisów"); }

/* ── Session ─────────────────────────────────────────────────────────── */
function saved() {
  try { var s = JSON.parse(sessionStorage.getItem(STORE) || "null"); return s && s.exp * 1000 > Date.now() ? s : null; }
  catch (e) { return null; }
}
function save(s) { try { sessionStorage.setItem(STORE, JSON.stringify(s)); } catch (e) {} }
function forget() { try { sessionStorage.removeItem(STORE); } catch (e) {} }

function post(body) {
  return fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, d: d }; });
    });
}

/* ── Screens ─────────────────────────────────────────────────────────── */
function showLogin(msg) {
  rows = []; list = [];
  $("app").hidden = true;
  $("login").hidden = false;
  $("tb").textContent = "";
  $("err").textContent = msg || "";
  $("pw").focus();
}
function showApp() {
  $("login").hidden = true;
  $("app").hidden = false;
}

$("lform").addEventListener("submit", function (ev) {
  ev.preventDefault();
  var pw = $("pw").value;
  if (!pw) return;
  $("go").disabled = true;
  $("err").textContent = "";
  post({ action: "login", password: pw }).then(function (r) {
    if (r.status === 200 && r.d.token) { $("pw").value = ""; save({ t: r.d.token, exp: r.d.exp }); load(); }
    else if (r.status === 401) { $("err").textContent = "Złe hasło."; $("pw").select(); }
    else if (r.status === 429) $("err").textContent = "Za dużo prób. Spróbuj za 15 minut.";
    else $("err").textContent = "Coś poszło nie tak. Spróbuj jeszcze raz.";
  }).catch(function () {
    $("err").textContent = "Brak połączenia z serwerem.";
  }).then(function () { $("go").disabled = false; });
});

$("logout").addEventListener("click", function () { forget(); showLogin(""); });
$("refresh").addEventListener("click", load);

/* ── Data ────────────────────────────────────────────────────────────── */
function load() {
  var s = saved();
  if (!s) { showLogin(""); return; }
  showApp();
  $("stamp").textContent = "Ładuję…";
  post({ action: "data", token: s.t }).then(function (r) {
    if (r.status === 401) { forget(); showLogin("Sesja wygasła. Zaloguj się jeszcze raz."); return; }
    if (r.status !== 200) { $("stamp").textContent = "Nie udało się pobrać danych. Dotknij Odśwież."; return; }
    render(r.d);
    $("stamp").textContent = "Zaktualizowano " + new Date().toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
  }).catch(function () {
    $("stamp").textContent = "Brak połączenia. Dotknij Odśwież.";
  });
}

function render(d) {
  total = d.total || 0;
  $("kTotal").textContent = total;
  $("kToday").textContent = d.today || 0;
  $("kWeek").textContent = d.week || 0;
  $("kEmail").textContent = d.email || 0;
  $("kPhone").textContent = d.phone || 0;
  $("kBoth").textContent = d.both || 0;
  chart(d.days || []);
  split("langs", [{ l: "Polski", n: d.pl || 0 }, { l: "Angielski", n: d.en || 0 }], total);
  var srcs = (d.src || []).map(function (x) { return { l: x.src || "bez źródła", n: x.n }; });
  split("srcs", srcs, total);
  rows = d.rows || [];
  $("q").value = "";
  filter();
}

/* 30 bars, one per day. Tap or hover a bar to read its day. */
function chart(days) {
  var box = $("bars"), max = 1, sum = 0;
  box.textContent = "";
  days.forEach(function (x) { if (x.n > max) max = x.n; sum += x.n; });
  var fallback = "Ostatnie 30 dni: " + zapisow(sum);
  $("read").textContent = fallback;
  days.forEach(function (x) {
    var b = el("button", "col" + (x.n ? " on" : ""));
    b.type = "button";
    var i = el("i");
    i.style.height = Math.max(x.n / max * 100, x.n ? 5 : 2) + "%";
    b.appendChild(i);
    var label = x.d.slice(8, 10) + "." + x.d.slice(5, 7) + " · " + zapisow(x.n);
    b.setAttribute("aria-label", label);
    var on = function () {
      var all = box.querySelectorAll(".sel");
      for (var k = 0; k < all.length; k++) all[k].classList.remove("sel");
      b.classList.add("sel");
      $("read").textContent = label;
    };
    b.addEventListener("mouseenter", on);
    b.addEventListener("focus", on);
    b.addEventListener("click", on);
    box.appendChild(b);
  });
  box.onmouseleave = function () {
    var all = box.querySelectorAll(".sel");
    for (var k = 0; k < all.length; k++) all[k].classList.remove("sel");
    $("read").textContent = fallback;
  };
  if (days.length) {
    $("ax0").textContent = days[0].d.slice(8, 10) + "." + days[0].d.slice(5, 7);
    $("ax1").textContent = "dziś";
  }
}

function split(id, items, all) {
  var box = $(id), max = 1;
  box.textContent = "";
  items = items.filter(function (x) { return x.n > 0; });
  if (!items.length) { box.appendChild(el("p", "none", "Brak danych.")); return; }
  items.forEach(function (x) { if (x.n > max) max = x.n; });
  items.forEach(function (x) {
    var row = el("div", "row"), head = el("div", "rl");
    head.appendChild(el("span", "", x.l));
    head.appendChild(el("span", "", x.n + (all ? " · " + Math.round(x.n / all * 100) + "%" : "")));
    var track = el("div", "track"), bar = el("i");
    bar.style.width = (x.n / max * 100) + "%";
    track.appendChild(bar);
    row.appendChild(head);
    row.appendChild(track);
    box.appendChild(row);
  });
}

/* ── List ────────────────────────────────────────────────────────────── */
function filter() {
  var q = $("q").value.trim().toLowerCase();
  list = !q ? rows : rows.filter(function (r) {
    return ((r.email || "") + " " + (r.phone || "") + " " + (r.src || "") + " " + (r.lang || "")).toLowerCase().indexOf(q) !== -1;
  });
  shown = STEP;
  table();
}

function when(iso) {
  try {
    return new Date(iso).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch (e) { return String(iso || ""); }
}

function cell(text, label, cls) {
  var td = el("td", cls || "", text);
  td.setAttribute("data-l", label);
  return td;
}

function table() {
  var tb = $("tb");
  tb.textContent = "";
  list.slice(0, shown).forEach(function (r) {
    var tr = el("tr");
    tr.appendChild(cell(r.id, "Miejsce", "n"));
    tr.appendChild(cell(r.email || "–", "E-mail", "em" + (r.email ? "" : " dim")));
    tr.appendChild(cell(r.phone || "–", "Telefon", r.phone ? "" : "dim"));
    var lang = el("td");
    lang.setAttribute("data-l", "Język");
    lang.appendChild(el("span", "pill" + (r.lang === "pl" ? " pl" : ""), r.lang === "pl" ? "PL" : "EN"));
    tr.appendChild(lang);
    tr.appendChild(cell(r.src || "–", "Źródło", r.src ? "" : "dim"));
    tr.appendChild(cell(when(r.at), "Zapisano", "dim"));
    tb.appendChild(tr);
  });
  var q = $("q").value.trim();
  $("lt").textContent = q ? "Znaleziono " + list.length + " z " + rows.length : "Zapisani (" + total + ")";
  var empty = $("empty");
  empty.hidden = list.length > 0;
  empty.textContent = rows.length ? "Nic nie pasuje do wyszukiwania." : "Nikt jeszcze się nie zapisał.";
  $("more").hidden = list.length <= shown;
  if (!$("more").hidden) $("more").textContent = "Pokaż więcej (jeszcze " + (list.length - shown) + ")";
  if (total > rows.length && !q) $("lt").textContent += " · lista: " + rows.length + " najnowszych";
}

$("q").addEventListener("input", filter);
$("more").addEventListener("click", function () { shown += STEP * 2; table(); });

$("copy").addEventListener("click", function () {
  var btn = this, mails = list.filter(function (r) { return r.email; }).map(function (r) { return r.email; });
  var done = function (t) { btn.textContent = t; setTimeout(function () { btn.textContent = "Kopiuj e-maile"; }, 1800); };
  if (!mails.length) { done("Brak e-maili"); return; }
  (navigator.clipboard ? navigator.clipboard.writeText(mails.join(", ")) : Promise.reject())
    .then(function () { done("Skopiowano " + mails.length); }, function () { done("Nie udało się"); });
});

/* A cell that starts with = + - @ would run as a formula in Excel, so it gets a ' in front (a plain +48 phone number is left alone). */
function csvCell(v) {
  var s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^\+\d[\d ]*$/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
$("csv").addEventListener("click", function () {
  var lines = [["miejsce", "email", "telefon", "jezyk", "zrodlo", "zapisano"].join(",")];
  list.forEach(function (r) {
    lines.push([r.id, r.email, r.phone, r.lang, r.src, r.at].map(csvCell).join(","));
  });
  var blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "scrollfee-zapisy-" + new Date().toISOString().slice(0, 10) + ".csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
});

load();
})();
