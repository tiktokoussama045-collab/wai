(() => {
const $ = s => document.querySelector(s);
const view = $("#view");
const KEY = "wai.v1";
let S = load();

function load() {
  try { return Object.assign({ answers: {}, scores: null, done: {}, notes: {}, today: null, streak: { last: null, n: 0 } }, JSON.parse(localStorage.getItem(KEY) || "{}")); }
  catch { return { answers: {}, scores: null, done: {}, notes: {}, today: null, streak: { last: null, n: 0 } }; }
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} }
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const day = (d = new Date()) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const book = id => BOOKS.find(b => b.id === id);
const lessonOf = key => { const [id, i] = key.split(":"); const b = book(id); return b && { b, i: +i, l: b.lessons[+i] }; };
const readMin = l => Math.max(2, Math.round((l.body + l.example + l.exercise).split(/\s+/).length / 120));

/* ---------- scoring & recommendation ---------- */
function computeScores() {
  const sum = {}, cnt = {};
  SURVEY.forEach((q, i) => {
    const a = S.answers[i]; if (!a) return;
    const v = q.r ? 6 - a : a;
    sum[q.d] = (sum[q.d] || 0) + v; cnt[q.d] = (cnt[q.d] || 0) + 1;
  });
  const out = {};
  Object.keys(DIMS).forEach(d => out[d] = cnt[d] ? Math.round((sum[d] / cnt[d] - 1) / 4 * 100) : 50);
  return out;
}
function ranked() {
  const sc = S.scores || {};
  return BOOKS.map((b, order) => {
    let s = 0;
    b.dims.forEach((d, k) => s += (100 - (sc[d] ?? 50)) * [1, .7, .5, .35][k]);
    const weakest = b.dims.slice().sort((x, y) => (sc[x] ?? 50) - (sc[y] ?? 50))[0];
    return { b, s: S.scores ? s / b.dims.length ** .3 : -order, weakest };
  }).sort((x, y) => y.s - x.s);
}
function weakDims(n = 3) {
  if (!S.scores) return [];
  return Object.keys(DIMS).sort((a, b) => S.scores[a] - S.scores[b]).slice(0, n);
}
function nextLesson(skip) {
  for (const { b } of ranked()) {
    const i = b.lessons.findIndex((_, k) => !S.done[b.id + ":" + k] && b.id + ":" + k !== skip);
    if (i >= 0) return b.id + ":" + i;
  }
  // all read → random review
  const b = BOOKS[Math.floor(Math.random() * BOOKS.length)];
  return b.id + ":" + Math.floor(Math.random() * b.lessons.length);
}
function todayKey() {
  if (!S.today || S.today.date !== day() || !lessonOf(S.today.key)) { S.today = { date: day(), key: nextLesson() }; save(); }
  return S.today.key;
}
function markDone(key) {
  if (S.done[key]) return;
  S.done[key] = day();
  const t = day(), y = day(new Date(Date.now() - 864e5));
  if (S.streak.last !== t) { S.streak.n = S.streak.last === y ? S.streak.n + 1 : 1; S.streak.last = t; }
  save(); scheduleReminders();
}
/* ---------- daily reminder (native only) ---------- */
const LN = () => window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform() && Capacitor.Plugins.LocalNotifications;
const MSGS = [
  "3 دقايق ديال القراءة كيتسناوك 📖", "صفحة اليوم واجدة، شنو غادي تتعلم؟ 🌱", "خلي السلسلة 🔥 ما تتقطعش",
  "فكرة وحدة اليوم تقدر تبدّل نهارك 💡", "درس صغير + تمرين صغير = نسخة أحسن منك 🎯", "وقت الوعي: درس اليوم مستنيك 🪞"
];
async function scheduleReminders() {
  const ln = LN(); if (!ln) return;
  try {
    await ln.cancel({ notifications: Array.from({ length: 30 }, (_, i) => ({ id: i + 1 })) });
    const r = S.remind; if (!r || !r.on) return;
    let p = await ln.checkPermissions();
    if (p.display !== "granted") p = await ln.requestPermissions();
    if (p.display !== "granted") { S.remind.on = false; save(); alert("خاصك تعطي الإذن ديال الإشعارات من الإعدادات ديال التيليفون."); return; }
    const key = todayKey(), lt = lessonOf(key).l.t, list = [];
    for (let d = 0; d < 30; d++) {
      const at = new Date(); at.setDate(at.getDate() + d); at.setHours(r.h, r.m, 0, 0);
      if (at <= new Date() || (d === 0 && S.done[key])) continue;
      list.push({ id: d + 1, title: "وعي · قراءة اليوم",
        body: d === 0 ? "درس اليوم: " + lt : MSGS[(at.getDate()) % MSGS.length],
        schedule: { at, allowWhileIdle: true } });
    }
    if (list.length) await ln.schedule({ notifications: list });
  } catch (e) { console.warn("reminder", e); }
}
const pad = n => String(n).padStart(2, "0");
const remindCard = () => {
  if (!window.Capacitor) return ""; // web/iPhone: no scheduled local notifications
  const r = S.remind || { on: false, h: 20, m: 0 };
  return `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
      <div><b>⏰ التذكير اليومي</b><div class="mute small">إشعار كل نهار باش تقرا درس اليوم</div></div>
      <label class="sw"><input type="checkbox" id="rOn" ${r.on ? "checked" : ""}><i></i></label></div>
    <div style="display:flex;align-items:center;gap:10px;margin-top:12px"><span class="small">الساعة:</span>
      <input type="time" id="rTime" value="${pad(r.h)}:${pad(r.m)}"></div>
    ${LN() ? "" : `<p class="mute small" style="margin:10px 0 0">التذكير كيخدم غير فالتطبيق على التيليفون.</p>`}</div>`;
};
function setRemind() {
  const on = $("#rOn").checked, [h, m] = ($("#rTime").value || "20:00").split(":").map(Number);
  S.remind = { on, h, m }; save(); scheduleReminders();
}
document.addEventListener("change", e => { if (e.target.id === "rOn" || e.target.id === "rTime") setRemind(); });

function streakNow() { const t = day(), y = day(new Date(Date.now() - 864e5)); return (S.streak.last === t || S.streak.last === y) ? S.streak.n : 0; }

/* ---------- pieces ---------- */
const cover = (b, big) => `<div class="cover${big ? " big" : ""}" style="background:${b.color};color:${b.dark ? "#222" : b.accent}">
  <span>${esc(b.title)}</span><i>${esc(b.author)}</i></div>`;
const bookProg = b => b.lessons.filter((_, k) => S.done[b.id + ":" + k]).length;

/* ---------- views ---------- */
const V = {};

V.today = () => {
  if (!S.scores && !S.skipSurvey) {
    return `<div class="card hero">
      <h1>مرحبا 👋</h1>
      <p style="line-height:1.9">هاد التطبيق كيعطيك <b>كل نهار جزء صغير</b> (صفحة ولا جوج، 3 دقايق) من كتاب فالذكاء العاطفي، مشروح بالعربية مع مثال وتمرين.</p>
      <p style="line-height:1.9" class="mute">باش نختارو ليك الكتب اللي محتاجها بصح، جاوب على استبيان قصير (20 سؤال، دقيقتين). ما كاينش جواب صحيح ولا غالط، كون صادق مع راسك.</p>
      <button class="btn block" data-act="survey">ابدا الاستبيان</button>
      <p style="text-align:center;margin:12px 0 0"><button class="back" data-act="skip">تخطى دابا وبدا بالقراءة</button></p>
    </div>`;
  }
  const key = todayKey(), { b, i, l } = lessonOf(key);
  const r = ranked().find(x => x.b === b);
  const done = !!S.done[key];
  const total = Object.keys(S.done).length;
  return `
    <p class="mute small" style="margin:0 0 8px">${new Date().toLocaleDateString("ar-MA", { weekday: "long", day: "numeric", month: "long" })}</p>
    <h1>قراءة اليوم</h1>
    <div class="card hero" data-open="${key}">
      <div class="bookrow">${cover(b, true)}
        <div><span class="pill gold">الدرس ${i + 1} من ${b.lessons.length}</span>
          <h3 style="font-size:19px;line-height:1.5">${esc(l.t)}</h3>
          <div class="mute small">${esc(b.title)} — ${esc(b.author)}</div>
          <div class="mute small" style="margin-top:6px">⏱ ${readMin(l)} دقايق ${done ? " · ✅ قريتيه" : ""}</div>
        </div>
      </div>
      ${S.scores && r ? `<p class="small" style="margin:12px 0 0;line-height:1.8">💡 <b>علاش هاد الكتاب ليك:</b> كيعاونك ف«${DIMS[r.weakest].ar}» ${DIMS[r.weakest].icon}</p>` : ""}
      <button class="btn block" style="margin-top:14px" data-open="${key}">${done ? "عاود القراءة" : "ابدا القراءة"}</button>
    </div>
    ${done ? `<button class="btn ghost block" data-act="more">📖 بغيت درس آخر</button>` : ""}
    <h2>مقترح ليك</h2>
    ${ranked().slice(0, 4).map(({ b, weakest }) => `
      <div class="card bookrow" data-book="${b.id}">${cover(b)}
        <div style="flex:1"><h3>${esc(b.title)}</h3><div class="mute small">${esc(b.author)}</div>
          ${S.scores ? `<span class="pill" style="margin-top:6px">${DIMS[weakest].icon} ${DIMS[weakest].ar}</span>` : ""}
          <div class="prog"><b style="width:${bookProg(b) / b.lessons.length * 100}%"></b></div></div>
      </div>`).join("")}
    <p class="mute small" style="text-align:center">قريتي ${total} درس حتى لدابا</p>
    ${!S.remind ? remindCard() : ""}
    ${!S.scores ? `<button class="btn ghost block" data-act="survey">🧭 دير الاستبيان باش نخصّصو ليك الاقتراحات</button>` : ""}`;
};

let qi = 0;
V.survey = () => {
  const q = SURVEY[qi], a = S.answers[qi];
  return `<button class="back" data-act="${qi ? "qprev" : "home"}">→ ${qi ? "السؤال السابق" : "رجوع"}</button>
    <div class="qprog">${SURVEY.map((_, k) => `<i class="${k <= qi ? "on" : ""}"></i>`).join("")}</div>
    <div class="card">
      <span class="pill">${qi + 1} / ${SURVEY.length}</span>
      <p class="q">${esc(q.q)}</p>
      <div class="scale">${SCALE.map((s, k) => `<button data-ans="${k + 1}" class="${a === k + 1 ? "sel" : ""}">${s}</button>`).join("")}</div>
    </div>`;
};

V.profile = () => {
  if (!S.scores) return `<div class="empty"><p style="font-size:40px">🧭</p><p>ما درتيش الاستبيان مازال.</p><button class="btn" data-act="survey">ابدا الاستبيان</button></div>${remindCard()}`;
  const dims = Object.keys(DIMS).sort((a, b) => S.scores[a] - S.scores[b]);
  const col = v => v < 40 ? "var(--red)" : v < 65 ? "var(--gold)" : "var(--green)";
  const w = weakDims(3);
  return `<h1>الملف ديالي</h1>
    <div class="card hero"><b>فين خاصك تخدم أكثر:</b>
      ${w.map(d => `<p style="margin:10px 0 0;line-height:1.8">${DIMS[d].icon} <b>${DIMS[d].ar}</b> <span class="mute small">— ${DIMS[d].desc}</span></p>`).join("")}
    </div>
    <div class="card">${dims.map(d => `<div class="dim"><div class="lbl"><span>${DIMS[d].icon} ${DIMS[d].ar}</span><span class="mute">${S.scores[d]}%</span></div>
      <div class="bar"><b style="width:${Math.max(4, S.scores[d])}%;background:${col(S.scores[d])}"></b></div></div>`).join("")}
      <p class="mute small" style="line-height:1.8;margin-top:14px">هادي ماشي تشخيص نفسي، غير صورة تقريبية على حسب الأجوبة ديالك باش نختارو ليك الكتب. عاود الاستبيان كل شهر وشوف التطور.</p>
    </div>
    <h2>الكتب المناسبة ليك بالترتيب</h2>
    ${ranked().map(({ b, weakest }, k) => `<div class="card bookrow" data-book="${b.id}">
        <b style="color:var(--gold);font-size:20px;width:22px">${k + 1}</b>${cover(b)}
        <div style="flex:1"><h3>${esc(b.title)}</h3><div class="mute small">${esc(b.author)}</div>
        <span class="pill" style="margin-top:6px">${DIMS[weakest].icon} ${DIMS[weakest].ar}</span></div></div>`).join("")}
    ${remindCard()}
    <button class="btn ghost block" data-act="resurvey">🔄 عاود الاستبيان</button>
    <p class="mute small" style="text-align:center;opacity:.6;margin-top:16px">الإصدار ${esc(window.WAI_VERSION || "")}</p>`;
};

V.library = () => `<h1>المكتبة</h1><p class="mute small" style="margin-top:-6px">${BOOKS.length} كتاب · ${BOOKS.reduce((n, b) => n + b.lessons.length, 0)} درس مشروح</p>
  ${BOOKS.map(b => `<div class="card bookrow" data-book="${b.id}">${cover(b)}
    <div style="flex:1"><h3>${esc(b.title)}</h3><div class="en">${esc(b.en)}</div><div class="mute small">${esc(b.author)} · ${b.year}</div>
    <div class="prog"><b style="width:${bookProg(b) / b.lessons.length * 100}%"></b></div>
    <div class="mute small" style="margin-top:4px">${bookProg(b)}/${b.lessons.length} دروس</div></div></div>`).join("")}`;

V.book = id => {
  const b = book(id);
  return `<button class="back" data-act="library">→ المكتبة</button>
    <div class="card hero"><div class="bookrow">${cover(b, true)}<div>
      <h1 style="margin:0 0 4px;font-size:20px;line-height:1.5">${esc(b.title)}</h1>
      <div class="en">${esc(b.en)}</div><div class="mute small">${esc(b.author)} · ${b.year}</div>
      <div style="margin-top:8px">${b.dims.map(d => `<span class="pill">${DIMS[d].icon} ${DIMS[d].ar}</span>`).join("")}</div></div></div>
      <p style="line-height:1.9;margin:14px 0 0">${esc(b.why)}</p></div>
    <h2>الدروس</h2>
    ${b.lessons.map((l, i) => { const k = b.id + ":" + i; return `<div class="card" data-open="${k}">
      <div style="display:flex;justify-content:space-between;gap:10px"><b>${i + 1}. ${esc(l.t)}</b><span>${S.done[k] ? "✅" : "○"}</span></div>
      <p class="mute small" style="margin:6px 0 0;line-height:1.8">${esc(l.idea)}</p></div>`; }).join("")}`;
};

V.lesson = key => {
  const { b, i, l } = lessonOf(key), done = !!S.done[key];
  const next = i + 1 < b.lessons.length ? b.id + ":" + (i + 1) : null;
  return `<button class="back" data-book="${b.id}">→ ${esc(b.title)}</button>
    <div class="bookrow" style="margin-bottom:6px">${cover(b)}<div><span class="pill gold">الدرس ${i + 1} من ${b.lessons.length}</span>
      <div class="mute small">${esc(b.author)} · ⏱ ${readMin(l)} دقايق</div></div></div>
    <h2 class="lesson-h">${esc(l.t)}</h2>
    <div class="box idea"><b>💡 الفكرة</b>${esc(l.idea)}</div>
    <div class="reader">${l.body.split("\n\n").map(p => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("")}</div>
    <div class="box ex"><b>🎬 مثال من الحياة</b>${esc(l.example)}</div>
    <div class="box do"><b>🎯 تمرين اليوم</b>${esc(l.exercise)}</div>
    <div class="take">«${esc(l.takeaway)}»</div>
    <div class="card"><b class="small">✍️ شنو غادي تطبق؟ (اختياري)</b>
      <textarea id="note" placeholder="كتب ملاحظتك ولا كيفاش غادي تطبق هاد الفكرة...">${esc(S.notes[key] || "")}</textarea></div>
    ${done ? `<div class="done-badge">✅ قريتي هاد الدرس</div>` : `<button class="btn block" data-act="done" data-key="${key}">✔️ قريت — سجّل</button>`}
    <div class="row" style="margin-top:10px">
      ${next ? `<button class="btn ghost" data-open="${next}">الدرس الموالي ←</button>` : ""}
      <button class="btn ghost" data-act="home">الرئيسية</button></div>`;
};

V.notes = () => {
  const ks = Object.keys(S.notes).filter(k => S.notes[k].trim() && lessonOf(k));
  if (!ks.length) return `<h1>ملاحظاتي</h1><div class="empty"><p style="font-size:40px">✍️</p><p>ملي تكتب ملاحظة فشي درس، غادي تبان هنا.</p></div>`;
  return `<h1>ملاحظاتي</h1>${ks.map(k => { const { b, l } = lessonOf(k); return `<div class="card" data-open="${k}">
    <b>${esc(l.t)}</b><div class="mute small">${esc(b.title)}</div><div class="note">${esc(S.notes[k])}</div></div>`; }).join("")}`;
};

/* ---------- router ---------- */
let cur = ["today"];
function go(name, arg, push = true) {
  saveNote();
  cur = [name, arg];
  view.innerHTML = V[name](arg);
  document.querySelectorAll(".tabs button").forEach(t => t.classList.toggle("on", t.dataset.go === ({ book: "library", lesson: null, survey: "profile" }[name] ?? name)));
  $("#streak").textContent = "🔥 " + streakNow();
  window.scrollTo(0, 0);
  if (push) history.pushState({ name, arg }, "");
}
function saveNote() {
  const n = $("#note");
  if (n && cur[0] === "lesson") { const v = n.value; if (v.trim()) S.notes[cur[1]] = v; else delete S.notes[cur[1]]; save(); }
}
window.addEventListener("popstate", e => { const s = e.state || { name: "today" }; go(s.name, s.arg, false); });

document.addEventListener("click", e => {
  const t = e.target.closest("[data-go],[data-open],[data-book],[data-act],[data-ans]");
  if (!t) return;
  if (t.dataset.go) return go(t.dataset.go);
  if (t.dataset.ans) {
    S.answers[qi] = +t.dataset.ans; save();
    t.parentNode.querySelectorAll("button").forEach(x => x.classList.toggle("sel", x === t));
    setTimeout(() => {
      if (qi < SURVEY.length - 1) { qi++; go("survey", null, false); }
      else { S.scores = computeScores(); S.today = null; save(); go("profile"); }
    }, 220);
    return;
  }
  if (t.dataset.act) {
    const a = t.dataset.act;
    if (a === "survey") { qi = 0; return go("survey"); }
    if (a === "resurvey") { S.answers = {}; qi = 0; return go("survey"); }
    if (a === "skip") { S.skipSurvey = true; save(); return go("today"); }
    if (a === "qprev") { qi--; return go("survey", null, false); }
    if (a === "home") return go("today");
    if (a === "library") return go("library");
    if (a === "done") { markDone(t.dataset.key); saveNote(); return go("lesson", t.dataset.key, false); }
    if (a === "more") { S.today = { date: day(), key: nextLesson(S.today && S.today.key) }; save(); return go("lesson", S.today.key); }
  }
  if (t.dataset.open) return go("lesson", t.dataset.open);
  if (t.dataset.book) return go("book", t.dataset.book);
});
document.addEventListener("input", e => { if (e.target.id === "note") { clearTimeout(window._nt); window._nt = setTimeout(saveNote, 400); } });

history.replaceState({ name: "today" }, "");
go("today", null, false);
scheduleReminders();

/* ---------- over-the-air updates (GitHub Pages) ---------- */
const Up = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.CapacitorUpdater;
const vnum = v => String(v).split(".").map(n => parseInt(n, 10) || 0);
const newer = (a, b) => { const x = vnum(a), y = vnum(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
function banner(html) {
  let el = $("#upd");
  if (!el) { el = document.createElement("div"); el.id = "upd"; document.body.appendChild(el); }
  el.innerHTML = html; return el;
}
async function checkUpdate() {
  if (!Up || !window.WAI_UPDATE_URL) return;
  try {
    const r = await fetch(WAI_UPDATE_URL + "version.json?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) return;
    const v = await r.json();
    if (!newer(v.version, WAI_VERSION)) return;
    banner(`<span>⬇️ جارٍ تحميل التحديث ${esc(v.version)}…</span>`);
    const b = await Up.download({ url: WAI_UPDATE_URL + v.file, version: v.version });
    await Up.next({ id: b.id });
    const el = banner(`<span>✨ تحديث جديد ${esc(v.version)}${v.notes ? ": " + esc(v.notes) : ""}</span><button class="btn">تطبيق الآن</button>`);
    el.querySelector("button").onclick = () => Up.set({ id: b.id });
  } catch (e) { const el = $("#upd"); if (el) el.remove(); }
}
if (Up) { Up.notifyAppReady(); setTimeout(checkUpdate, 1500); }

/* ---------- web / iPhone (PWA) ---------- */
if (!window.Capacitor && "serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && cur[0] === "today") go("today", null, false); });
})();
