(() => {
const $ = s => document.querySelector(s);
const view = $("#view");
const KEY = "wai.v1";
const DEF = () => ({ answers: {}, scores: null, done: {}, notes: {}, hl: {}, favQ: {}, lib: {}, today: null, streak: { last: null, n: 0 },
  prefs: { fs: 2, theme: "dark", font: "naskh" } });
let S = load();

function load() {
  try { const s = Object.assign(DEF(), JSON.parse(localStorage.getItem(KEY) || "{}")); s.prefs = Object.assign(DEF().prefs, s.prefs); return s; }
  catch { return DEF(); }
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} }
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const day = (d = new Date()) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const book = id => BOOKS.find(b => b.id === id);
const lessonOf = key => { const [id, i] = String(key).split(":"); const b = book(id); return b && b.lessons[+i] && { b, i: +i, l: b.lessons[+i] }; };
const readMin = l => Math.max(2, Math.round((l.body + l.example + l.exercise).split(/\s+/).length / 120));
const bookMin = b => b.lessons.reduce((n, l) => n + readMin(l), 0);
const bookProg = b => b.lessons.filter((_, k) => S.done[b.id + ":" + k]).length;
const isNew = b => (Date.now() - new Date(b.added)) / 864e5 <= 7;
const hash = s => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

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
    (b.dims || []).forEach((d, k) => s += (100 - (sc[d] ?? 50)) * ([1, .7, .5, .35][k] || .3));
    const dims = b.dims || [];
    const weakest = dims.slice().sort((x, y) => (sc[x] ?? 50) - (sc[y] ?? 50))[0];
    const catW = b.cat === "eq" ? 1 : b.cat === "history" ? .5 : .85;
    return { b, s: S.scores ? s * catW / Math.max(1, dims.length) ** .3 : -order, weakest };
  }).sort((x, y) => y.s - x.s);
}
function weakDims(n = 3) {
  if (!S.scores) return [];
  return Object.keys(DIMS).sort((a, b) => S.scores[a] - S.scores[b]).slice(0, n);
}
function nextLesson(skip) {
  // finish a book already started first, then follow the recommendation order
  const order = ranked().map(r => r.b).sort((a, b) => (bookProg(b) > 0 && bookProg(b) < b.lessons.length) - (bookProg(a) > 0 && bookProg(a) < a.lessons.length));
  for (const b of order) {
    const i = b.lessons.findIndex((_, k) => !S.done[b.id + ":" + k] && b.id + ":" + k !== skip);
    if (i >= 0) return b.id + ":" + i;
  }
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
  const { b } = lessonOf(key); S.lib[b.id] = S.lib[b.id] || day();
  save(); scheduleReminders();
}
function streakNow() { const t = day(), y = day(new Date(Date.now() - 864e5)); return (S.streak.last === t || S.streak.last === y) ? S.streak.n : 0; }
const isTopic = b => b.kind === "topic";
const yr = b => b.year ? " · " + b.year : "";
const qBy = (b, i) => (b.qby && b.qby[i]) || b.author; // topics quote several thinkers
const allQuotes = () => BOOKS.flatMap(b => (b.quotes || []).map((q, i) => ({ q, b, id: b.id + "#" + i })));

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
  if (!window.Capacitor) return "";
  const r = S.remind || { on: false, h: 20, m: 0 };
  return `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
      <div><b>⏰ التذكير اليومي</b><div class="mute small">إشعار كل نهار باش تقرا درس اليوم</div></div>
      <label class="sw"><input type="checkbox" id="rOn" ${r.on ? "checked" : ""}><i></i></label></div>
    <div style="display:flex;align-items:center;gap:10px;margin-top:12px"><span class="small">الساعة:</span>
      <input type="time" id="rTime" value="${pad(r.h)}:${pad(r.m)}"></div></div>`;
};
function setRemind() {
  const on = $("#rOn").checked, [h, m] = ($("#rTime").value || "20:00").split(":").map(Number);
  S.remind = { on, h, m }; save(); scheduleReminders();
}

/* ---------- reading prefs (Kindle-style) ---------- */
const FS = [16, 18, 20, 23, 26];
function applyPrefs() {
  const p = S.prefs, r = document.documentElement;
  r.dataset.theme = p.theme;
  r.style.setProperty("--fs", FS[p.fs] + "px");
  r.style.setProperty("--readfont", p.font === "naskh" ? 'var(--read)' : 'var(--ui)');
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = getComputedStyle(r).getPropertyValue("--bg").trim() || "#14110f";
}

/* ---------- pieces ---------- */
function cover(b, size = "") {
  const fg = b.dark ? "#222" : b.accent, h = hash(b.id), ang = 20 + h % 140, icon = (CATS[b.cat] || {}).icon || "📘";
  return `<div class="cover ${size}" style="--c:${b.color};--a:${b.accent};--ang:${ang}deg;color:${fg}">
    <span class="cv-ic">${icon}</span><span class="cv-t">${esc(b.title)}</span><i>${esc(b.author)}</i>
    ${isNew(b) ? `<em class="badge">جديد</em>` : ""}</div>`;
}
const progBar = b => `<div class="prog"><b style="width:${bookProg(b) / b.lessons.length * 100}%"></b></div>`;
const tile = (b, sub) => `<div class="tile" data-book="${b.id}">${cover(b)}<div class="tile-t">${esc(b.title)}</div>
  <div class="tile-s">${sub != null ? sub : esc(b.author)}</div>${bookProg(b) ? progBar(b) : ""}</div>`;
const shelf = (title, books, more, sub) => books.length ? `<div class="shelf-h"><h2>${title}</h2>${more ? `<button class="link" ${more}>عرض الكل ←</button>` : ""}</div>
  <div class="shelf">${books.map(b => tile(b, sub && sub(b))).join("")}</div>` : "";
const row = (b, extra = "") => `<div class="card bookrow" data-book="${b.id}">${cover(b)}
  <div style="flex:1;min-width:0"><h3>${esc(b.title)}</h3><div class="en">${esc(b.en)}</div><div class="mute small">${esc(b.author)}${yr(b)}</div>
  ${extra}${progBar(b)}<div class="mute small" style="margin-top:4px">${bookProg(b)}/${b.lessons.length} دروس · ${bookMin(b)} دقيقة</div></div></div>`;
const inProgress = () => BOOKS.filter(b => bookProg(b) > 0 && bookProg(b) < b.lessons.length);
const nextOf = b => { const i = b.lessons.findIndex((_, k) => !S.done[b.id + ":" + k]); return b.id + ":" + (i < 0 ? 0 : i); };

/* ---------- views ---------- */
const V = {};

V.today = () => {
  if (!S.scores && !S.skipSurvey) {
    return `<div class="card hero">
      <h1>مرحبا 👋</h1>
      <p style="line-height:1.9">هاد التطبيق كيعطيك <b>كل نهار جزء صغير</b> (صفحة ولا جوج، 3 دقايق) من كتاب، مشروح بالعربية مع مثال وتمرين.</p>
      <p style="line-height:1.9" class="mute">باش نختارو ليك الكتب اللي محتاجها بصح، جاوب على استبيان قصير (20 سؤال، دقيقتين).</p>
      <button class="btn block" data-act="survey">ابدا الاستبيان</button>
      <p style="text-align:center;margin:12px 0 0"><button class="link" data-act="skip">تخطى دابا وبدا بالقراءة</button></p>
    </div>`;
  }
  const key = todayKey(), { b, i, l } = lessonOf(key);
  const r = ranked().find(x => x.b === b);
  const done = !!S.done[key];
  const aq = allQuotes(), qd = aq[hash(day()) % aq.length];
  const fresh = BOOKS.slice().sort((a, c) => c.added.localeCompare(a.added)).slice(0, 8);
  return `
    <p class="mute small" style="margin:0 0 8px">${new Date().toLocaleDateString("ar-MA", { weekday: "long", day: "numeric", month: "long" })}</p>
    <h1>قراءة اليوم</h1>
    <div class="card hero" data-open="${key}">
      <div class="bookrow">${cover(b, "big")}
        <div><span class="pill gold">الدرس ${i + 1} من ${b.lessons.length}</span>
          <h3 style="font-size:19px;line-height:1.5">${esc(l.t)}</h3>
          <div class="mute small">${esc(b.title)} — ${esc(b.author)}</div>
          <div class="mute small" style="margin-top:6px">⏱ ${readMin(l)} دقائق ${done ? " · ✅ قريتيه" : ""}</div>
        </div>
      </div>
      ${S.scores && r && r.weakest ? `<p class="small" style="margin:12px 0 0;line-height:1.8">💡 <b>علاش هاد الكتاب ليك:</b> كيعاونك ف«${DIMS[r.weakest].ar}» ${DIMS[r.weakest].icon}</p>` : ""}
      <button class="btn block" style="margin-top:14px" data-open="${key}">${done ? "عاود القراءة" : "ابدا القراءة"}</button>
    </div>
    ${done ? `<button class="btn ghost block" data-act="more">📖 بغيت درس آخر</button>` : ""}
    ${shelf("تابع القراءة", inProgress(), null, b => `${bookProg(b)}/${b.lessons.length} دروس`)}
    ${shelf("مقترح ليك", ranked().slice(0, 8).map(x => x.b), `data-go="discover"`)}
    ${shelf("🆕 جديد في المكتبة", fresh, `data-go="discover"`)}
    <div class="card qcard" data-book="${qd.b.id}">
      <div class="mute small">💬 اقتباس اليوم</div>
      <p class="qtext">«${esc(qd.q)}»</p>
      <div class="qfoot"><span class="mute small">— ${esc(qBy(qd.b, +qd.id.split("#")[1]))}، ${esc(qd.b.title)}</span>
        <button class="heart ${S.favQ[qd.id] ? "on" : ""}" data-fav="${qd.id}">${S.favQ[qd.id] ? "♥" : "♡"}</button></div>
    </div>
    ${!S.remind ? remindCard() : ""}
    ${!S.scores ? `<button class="btn ghost block" data-act="survey">🧭 دير الاستبيان باش نخصّصو ليك الاقتراحات</button>` : ""}`;
};

let disc = { cat: null, q: "" };
V.discover = () => {
  const q = disc.q.trim().toLowerCase();
  const chips = `<div class="chips"><button class="chip ${!disc.cat ? "on" : ""}" data-cat="">الكل</button>
    ${Object.entries(CATS).map(([k, c]) => `<button class="chip ${disc.cat === k ? "on" : ""}" data-cat="${k}">${c.icon} ${c.ar}</button>`).join("")}</div>`;
  const search = `<div class="search"><span>🔎</span><input id="q" type="search" placeholder="ابحث عن كتاب، كاتب، أو درس..." value="${esc(disc.q)}"></div>`;
  let body = "";
  if (q) {
    const bs = BOOKS.filter(b => (b.title + b.en + b.author).toLowerCase().includes(q));
    const ls = BOOKS.flatMap(b => b.lessons.map((l, i) => ({ b, l, i }))).filter(x => (x.l.t + x.l.idea).toLowerCase().includes(q)).slice(0, 20);
    body = (bs.length ? `<h2>كتب ومواضيع (${bs.length})</h2>` + bs.map(b => row(b)).join("") : "") +
      (ls.length ? `<h2>دروس (${ls.length})</h2>` + ls.map(x => `<div class="card" data-open="${x.b.id}:${x.i}"><b>${esc(x.l.t)}</b>
        <div class="mute small">${esc(x.b.title)} · الدرس ${x.i + 1}</div></div>`).join("") : "") ||
      `<div class="empty">ما لقينا والو لـ«${esc(disc.q)}»</div>`;
  } else if (disc.cat) {
    const c = CATS[disc.cat], bs = BOOKS.filter(b => b.cat === disc.cat);
    body = `<div class="card cat-hero"><div style="font-size:34px">${c.icon}</div><h2 style="margin:6px 0">${c.ar}</h2>
      <p class="mute small" style="margin:0;line-height:1.8">${c.desc}</p><div class="mute small" style="margin-top:6px">${bs.length === 1 ? "كتاب واحد" : bs.length + (bs.every(isTopic) ? " مواضيع" : " كتب")}</div></div>
      <div class="grid">${bs.map(b => tile(b)).join("")}</div>`;
  } else {
    body = Object.entries(CATS).map(([k, c]) => {
      const bs = BOOKS.filter(b => b.cat === k);
      return shelf(`${c.icon} ${c.ar} <span class="mute small">(${bs.length})</span>`, bs, `data-cat="${k}"`);
    }).join("");
  }
  return `<h1>اكتشف</h1><p class="mute small" style="margin-top:-6px">${BOOKS.filter(b => !isTopic(b)).length} كتاب · ${BOOKS.filter(isTopic).length} مواضيع · ${BOOKS.reduce((n, b) => n + b.lessons.length, 0)} درس · ${Object.keys(CATS).length} تصنيفات</p>
    ${search}${chips}<div id="dres">${body}</div>`;
};

let libTab = "reading";
V.mylib = () => {
  const reading = inProgress();
  const done = BOOKS.filter(b => bookProg(b) === b.lessons.length);
  const saved = BOOKS.filter(b => S.lib[b.id] && !bookProg(b));
  const lists = { reading: [reading, "ما بديتي حتى كتاب مازال. اختار واحد من «اكتشف»."], saved: [saved, "حتى كتاب ما زدتيه لمكتبتك. ضغط «➕ أضف لمكتبتي» فصفحة أي كتاب."], done: [done, "ملي تكمل كتاب، غادي يبان هنا 🏆"] };
  const [list, emptyMsg] = lists[libTab];
  return `<h1>مكتبتي</h1>
    <div class="seg">${[["reading", "كنقرا", reading.length], ["saved", "محفوظة", saved.length], ["done", "سالاو", done.length]]
      .map(([k, t, n]) => `<button class="${libTab === k ? "on" : ""}" data-lib="${k}">${t} <small>${n}</small></button>`).join("")}</div>
    ${list.length ? list.map(b => row(b, libTab === "reading" ? `<button class="btn mini" data-open="${nextOf(b)}">تابع ←</button>` : "")).join("") : `<div class="empty">${emptyMsg}</div>`}`;
};

let bookTab = "about";
V.book = id => {
  const b = book(id), p = bookProg(b), c = CATS[b.cat] || {};
  const myHl = b.lessons.flatMap((_, i) => (S.hl[b.id + ":" + i] || []).map(t => ({ t, i })));
  const tabs = { about: isTopic(b) ? "عن الموضوع" : "عن الكتاب", toc: `الفهرس (${b.lessons.length})`, quotes: `اقتباسات (${(b.quotes || []).length + myHl.length})` };
  let content = "";
  if (bookTab === "about") content = `<p class="about">${esc(b.why)}</p>
      <div class="facts"><div><b>${b.lessons.length}</b><span>دروس</span></div><div><b>${bookMin(b)}</b><span>دقيقة</span></div>${b.year ? `<div><b>${b.year}</b><span>${typeof b.year === "string" ? "زمن الكتابة" : "سنة النشر"}</span></div>` : `<div><b>💡</b><span>موضوع</span></div>`}</div>
      <p class="mute small">المحاور: ${(b.dims || []).map(d => `<span class="pill">${DIMS[d].icon} ${DIMS[d].ar}</span>`).join("") || "—"}</p>
      <p class="mute small" style="line-height:1.8">📝 ${isTopic(b) ? "هذا موضوع وليس كتاباً: دروس مبسّطة تجمع أفكار أكثر من مفكّر." : "الدروس شروحات مبسّطة بالعربية لأفكار الكتاب الأساسية، وليست نصّ الكتاب كاملاً."}</p>`;
  if (bookTab === "toc") content = b.lessons.map((l, i) => { const k = b.id + ":" + i; return `<div class="card toc" data-open="${k}">
      <span class="num ${S.done[k] ? "ok" : ""}">${S.done[k] ? "✓" : i + 1}</span><div><b>${esc(l.t)}</b>
      <p class="mute small" style="margin:4px 0 0;line-height:1.7">${esc(l.idea)}</p><span class="mute small">⏱ ${readMin(l)} د</span></div></div>`; }).join("");
  if (bookTab === "quotes") content = (b.quotes || []).map((q, i) => qCard(q, b, b.id + "#" + i)).join("") +
      (myHl.length ? `<h2>✨ تظليلاتي</h2>` + myHl.map(h => `<div class="card hlcard" data-open="${b.id}:${h.i}"><p class="qtext small">«${esc(h.t)}»</p><span class="mute small">الدرس ${h.i + 1}</span></div>`).join("") : "") ||
      `<div class="empty">ما كاين حتى اقتباس مازال.</div>`;
  return `<button class="back" data-back>→ رجوع</button>
    <div class="bookhead">${cover(b, "xl")}
      <div><span class="pill">${c.icon || ""} ${c.ar || ""}</span>
      <h1 style="margin:6px 0 4px;font-size:21px;line-height:1.5">${esc(b.title)}</h1>
      <div class="en">${esc(b.en)}</div><div class="mute small">${esc(b.author)}${yr(b)}</div>
      ${p ? `${progBar(b)}<div class="mute small" style="margin-top:4px">${Math.round(p / b.lessons.length * 100)}% مقروء</div>` : ""}</div></div>
    <div class="row" style="margin:14px 0">
      <button class="btn" data-open="${nextOf(b)}">${p ? (p === b.lessons.length ? "↺ عاود من الأول" : "📖 تابع القراءة") : "📖 ابدا القراءة"}</button>
      <button class="btn ghost" data-act="lib" data-id="${b.id}">${S.lib[b.id] ? "✓ فمكتبتي" : "➕ أضف لمكتبتي"}</button></div>
    <div class="seg">${Object.entries(tabs).map(([k, t]) => `<button class="${bookTab === k ? "on" : ""}" data-btab="${k}">${t}</button>`).join("")}</div>
    ${content}`;
};

const qCard = (q, b, id, showBook) => `<div class="card qcard">
  <p class="qtext">«${esc(q)}»</p>
  <div class="qfoot"><span class="mute small" ${showBook ? `data-book="${b.id}"` : ""}>— ${esc(qBy(b, +id.split("#")[1]))}${showBook ? "، " + esc(b.title) : ""}</span>
  <button class="heart ${S.favQ[id] ? "on" : ""}" data-fav="${id}">${S.favQ[id] ? "♥" : "♡"}</button></div></div>`;

// optional check-up at the end of a lesson: l.quiz = [{ q, o: [3 options], a: index of the right one }]
const quizCard = l => !l.quiz ? "" : `<div class="card quiz"><b>🧩 شنو بقا فبالك؟</b>${l.quiz.map(x => `<div class="qz"><p>${esc(x.q)}</p>
  ${x.o.map((o, k) => `<button data-quiz="${k === x.a ? 1 : 0}">${esc(o)}</button>`).join("")}</div>`).join("")}<p class="mute small qz-res" aria-live="polite"></p></div>`;
function answerQuiz(t) { // no re-render: keeps the scroll position and the note being typed
  const box = t.closest(".qz"), card = t.closest(".quiz");
  box.querySelectorAll("button").forEach(b => { b.disabled = true; if (b.dataset.quiz === "1") { b.classList.add("ok"); b.textContent = "✓ " + b.textContent; } });
  if (t.dataset.quiz !== "1") { t.classList.add("no"); t.textContent = "✕ " + t.textContent; } else box.classList.add("right");
  const n = card.querySelectorAll(".qz").length;
  if (card.querySelectorAll(".qz button.ok").length === n) { const r = card.querySelectorAll(".qz.right").length;
    card.querySelector(".qz-res").textContent = `${r} من ${n} · ${r === n ? "👏 ممتاز!" : "رجع شوف الفكرة الفوق، ما كاين مشكل."}`; }
}

V.lesson = key => {
  const { b, i, l } = lessonOf(key), done = !!S.done[key];
  const next = i + 1 < b.lessons.length ? b.id + ":" + (i + 1) : null, prev = i > 0 ? b.id + ":" + (i - 1) : null;
  const hls = S.hl[key] || [];
  const mark = html => { hls.forEach(h => { const e = esc(h); const at = html.indexOf(e); if (at >= 0) html = html.slice(0, at) + "<mark>" + e + "</mark>" + html.slice(at + e.length); }); return html; };
  const paras = l.body.split("\n\n").map(p => `<p>${mark(esc(p)).replace(/\n/g, "<br>")}</p>`);
  const qs = b.quotes || [];
  if (qs.length) paras.splice(Math.min(2, paras.length), 0, `<div class="inq">💬 <span>«${esc(qs[i % qs.length])}»</span><small>— ${esc(qBy(b, i % qs.length))}</small></div>`);
  return `<div class="rbar"><button class="back" data-book="${b.id}">→</button><div class="rbar-t">${esc(b.title)}</div>
      <button class="iconbtn" data-act="quotes-sheet" title="اقتباسات">💬</button><button class="iconbtn" data-act="aa" title="إعدادات القراءة">Aa</button></div>
    <div class="rprog"><b style="width:${(i + (done ? 1 : 0)) / b.lessons.length * 100}%"></b></div>
    <div class="reader-wrap">
    <span class="pill gold">الدرس ${i + 1} من ${b.lessons.length} · ⏱ ${readMin(l)} دقائق</span>
    <h2 class="lesson-h">${esc(l.t)}</h2>
    <div class="box idea"><b>💡 الفكرة</b>${mark(esc(l.idea))}</div>
    <div class="reader" id="reader">${paras.join("")}</div>
    <div class="box ex"><b>🎬 مثال من الحياة</b>${mark(esc(l.example))}</div>
    <div class="box do"><b>🎯 تمرين اليوم</b>${mark(esc(l.exercise))}</div>
    ${l.note ? `<div class="box warn"><b>🤍 ملاحظة</b>${esc(l.note)}</div>` : ""}
    <div class="take">«${esc(l.takeaway)}»</div>
    ${quizCard(l)}
    <p class="mute small" style="text-align:center">✨ حدّد أي جملة فالنص باش تظلّلها وتحفظها فالاقتباسات</p>
    <div class="card"><b class="small">✍️ شنو غادي تطبق؟ (اختياري)</b>
      <textarea id="note" placeholder="كتب ملاحظتك ولا كيفاش غادي تطبق هاد الفكرة...">${esc(S.notes[key] || "")}</textarea></div>
    ${done ? `<div class="done-badge">✅ قريتي هاد الدرس</div>` : `<button class="btn block" data-act="done" data-key="${key}">✔️ قريت — سجّل</button>`}
    <div class="row" style="margin-top:10px">
      ${prev ? `<button class="btn ghost" data-open="${prev}">→ السابق</button>` : ""}
      ${next ? `<button class="btn ghost" data-open="${next}">الموالي ←</button>` : `<button class="btn ghost" data-book="${b.id}">🏁 ${isTopic(b) ? "صفحة الموضوع" : "صفحة الكتاب"}</button>`}</div>
    </div>`;
};

let qTab = "books", qCat = "";
V.quotes = () => {
  const fav = allQuotes().filter(x => S.favQ[x.id]);
  const hlKeys = Object.keys(S.hl).filter(k => S.hl[k].length && lessonOf(k));
  const noteKeys = Object.keys(S.notes).filter(k => S.notes[k].trim() && lessonOf(k));
  let body = "";
  if (qTab === "books") {
    const list = allQuotes().filter(x => !qCat || x.b.cat === qCat);
    body = `<div class="chips"><button class="chip ${!qCat ? "on" : ""}" data-qcat="">الكل</button>
      ${Object.entries(CATS).map(([k, c]) => `<button class="chip ${qCat === k ? "on" : ""}" data-qcat="${k}">${c.icon} ${c.ar}</button>`).join("")}</div>` +
      list.map(x => qCard(x.q, x.b, x.id, true)).join("");
  } else if (qTab === "fav") {
    body = fav.length ? fav.map(x => qCard(x.q, x.b, x.id, true)).join("") : `<div class="empty"><p style="font-size:36px">♡</p>ضغط ♡ على أي اقتباس باش تحفظو هنا.</div>`;
  } else if (qTab === "hl") {
    body = hlKeys.length ? hlKeys.map(k => { const { b, i, l } = lessonOf(k); return `<div class="card"><div data-open="${k}"><b class="small">${esc(b.title)}</b>
      <div class="mute small">الدرس ${i + 1}: ${esc(l.t)}</div></div>
      ${S.hl[k].map((t, j) => `<div class="hlrow"><mark>${esc(t)}</mark><button class="x" data-delhl="${k}|${j}">✕</button></div>`).join("")}</div>`; }).join("")
      : `<div class="empty"><p style="font-size:36px">✨</p>وانت كتقرا، حدّد جملة وضغط «ظلّل» باش تبان هنا.</div>`;
  } else {
    body = noteKeys.length ? noteKeys.map(k => { const { b, l } = lessonOf(k); return `<div class="card" data-open="${k}">
      <b>${esc(l.t)}</b><div class="mute small">${esc(b.title)}</div><div class="note">${esc(S.notes[k])}</div></div>`; }).join("")
      : `<div class="empty"><p style="font-size:36px">✍️</p>ملي تكتب ملاحظة فشي درس، غادي تبان هنا.</div>`;
  }
  return `<h1>الاقتباسات</h1>
    <div class="seg">${[["books", "من الكتب"], ["fav", "♥ المفضلة"], ["hl", "✨ تظليلاتي"], ["notes", "✍️ ملاحظاتي"]]
      .map(([k, t]) => `<button class="${qTab === k ? "on" : ""}" data-qtab="${k}">${t}</button>`).join("")}</div>${body}`;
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

// reading calendar: last 12 weeks, one square per day (Monday first), darker = more lessons
const heatmap = () => {
  const cnt = {}; Object.keys(S.done).forEach(k => cnt[S.done[k]] = (cnt[S.done[k]] || 0) + 1);
  const t = new Date(); t.setHours(12, 0, 0, 0);
  const n = 77 + (t.getDay() + 6) % 7 + 1;
  const cells = Array.from({ length: n }, (_, i) => { const d = new Date(t); d.setDate(t.getDate() - (n - 1 - i)); const k = day(d); return `<i class="h${Math.min(3, cnt[k] || 0)}" title="${k}"></i>`; }).join("");
  const min = weekKeys().reduce((m, k) => m + readMin(lessonOf(k).l), 0);
  return `<div class="card"><div class="lbl heat-h"><b>📅 أيام القراءة</b><span class="mute small">${min} دقيقة فآخر 7 أيام</span></div><div class="heat">${cells}</div><p class="mute small" style="margin:10px 0 0">آخر 12 أسبوع. كل مربع نهار، وكلما كان لونو أقوى راك قريتي أكثر.</p></div>`;
};

V.profile = () => {
  const read = Object.keys(S.done).length, fin = BOOKS.filter(b => bookProg(b) === b.lessons.length).length;
  const hlN = Object.values(S.hl).reduce((n, a) => n + a.length, 0);
  const stats = `<div class="facts card"><div><b>${read}</b><span>درس مقروء</span></div><div><b>${fin}</b><span>كتاب كامل</span></div><div><b>${streakNow()}</b><span>🔥 أيام</span></div><div><b>${hlN}</b><span>تظليل</span></div></div>${heatmap()}`;
  const tail = `<button class="btn ghost block" data-act="week" style="margin-bottom:14px">🗓️ مراجعة الأسبوع (${weekKeys().length})</button>${remindCard()}
    <button class="btn ghost block" data-act="update" style="margin-top:14px">🔄 قلّب على تحديث</button>
    <p class="mute small" style="text-align:center;opacity:.6;margin-top:16px">الإصدار ${esc(window.WAI_VERSION || "")}</p>`;
  if (!S.scores) return `<h1>ملفي</h1>${stats}<div class="empty"><p style="font-size:40px">🧭</p><p>ما درتيش الاستبيان مازال.</p><button class="btn" data-act="survey">ابدا الاستبيان</button></div>${tail}`;
  const dims = Object.keys(DIMS).sort((a, b) => S.scores[a] - S.scores[b]);
  const col = v => v < 40 ? "var(--red)" : v < 65 ? "var(--gold)" : "var(--green)";
  const w = weakDims(3);
  return `<h1>ملفي</h1>${stats}
    <div class="card hero"><b>فين خاصك تخدم أكثر:</b>
      ${w.map(d => `<p style="margin:10px 0 0;line-height:1.8">${DIMS[d].icon} <b>${DIMS[d].ar}</b> <span class="mute small">— ${DIMS[d].desc}</span></p>`).join("")}
    </div>
    <div class="card">${dims.map(d => `<div class="dim"><div class="lbl"><span>${DIMS[d].icon} ${DIMS[d].ar}</span><span class="mute">${S.scores[d]}%</span></div>
      <div class="bar"><b style="width:${Math.max(4, S.scores[d])}%;background:${col(S.scores[d])}"></b></div></div>`).join("")}
      <p class="mute small" style="line-height:1.8;margin-top:14px">هادي ماشي تشخيص نفسي، غير صورة تقريبية باش نختارو ليك الكتب. عاود الاستبيان كل شهر وشوف التطور.</p>
    </div>
    <h2>الكتب المناسبة ليك بالترتيب</h2>
    ${ranked().slice(0, 10).map(({ b, weakest }, k) => `<div class="card bookrow" data-book="${b.id}">
        <b style="color:var(--gold);font-size:20px;width:22px">${k + 1}</b>${cover(b)}
        <div style="flex:1"><h3>${esc(b.title)}</h3><div class="mute small">${esc(b.author)}</div>
        ${weakest ? `<span class="pill" style="margin-top:6px">${DIMS[weakest].icon} ${DIMS[weakest].ar}</span>` : ""}</div></div>`).join("")}
    <button class="btn ghost block" data-act="resurvey">🔄 عاود الاستبيان</button>${tail}`;
};

/* ---------- sheets (reading settings, quotes while reading) ---------- */
function sheet(html) {
  closeSheet();
  const el = document.createElement("div"); el.id = "sheet";
  el.innerHTML = `<div class="sh-bg" data-act="close-sheet"></div><div class="sh">${html}</div>`;
  document.body.appendChild(el);
}
function closeSheet() { const s = $("#sheet"); if (s) s.remove(); }
const aaSheet = () => { const p = S.prefs; return `<div class="sh-h"><b>إعدادات القراءة</b><button class="x" data-act="close-sheet">✕</button></div>
  <div class="mute small">حجم الخط</div>
  <div class="row" style="align-items:center;margin:8px 0 14px"><button class="btn ghost" data-fs="-1">A−</button>
    <div class="fsdots">${FS.map((_, k) => `<i class="${k <= p.fs ? "on" : ""}"></i>`).join("")}</div><button class="btn ghost" data-fs="1">A+</button></div>
  <div class="mute small">الخلفية</div>
  <div class="themes">${[["dark", "داكن"], ["sepia", "ورقي"], ["light", "فاتح"]].map(([k, t]) => `<button class="th th-${k} ${p.theme === k ? "on" : ""}" data-theme="${k}">${t}</button>`).join("")}</div>
  <div class="mute small" style="margin-top:14px">نوع الخط</div>
  <div class="themes">${[["naskh", "نسخ (كتاب)"], ["sans", "عادي"]].map(([k, t]) => `<button class="th ${p.font === k ? "on" : ""}" data-font="${k}">${t}</button>`).join("")}</div>`; };

// shown once, when the last unread lesson of a book is marked as read
// lessons read in the last 7 days (S.done stores the day each lesson was read)
const weekKeys = () => { const from = day(new Date(Date.now() - 6 * 864e5)); return Object.keys(S.done).filter(k => S.done[k] >= from && lessonOf(k)).sort((a, b) => S.done[a] < S.done[b] ? 1 : -1); };
const weekSheet = () => { const ks = weekKeys(); return `<div class="sh-h"><b>🗓️ مراجعة الأسبوع</b><button class="x" data-act="close-sheet">✕</button></div>
  <div class="sh-scroll">${ks.length ? `<p class="mute small" style="margin-top:0">الدروس فآخر 7 أيام: ${ks.length}. ورك على أي درس باش تعاود تقراه.</p>` + ks.map(k => { const { b, l } = lessonOf(k);
    return `<div class="note" data-open="${k}">💡 ${esc(l.takeaway)}<div class="mute small">${esc(l.t)} · ${esc(b.title)}</div></div>`; }).join("") : `<div class="empty">ما قريتي حتى درس هاد الأسبوع. درس واحد اليوم كافي باش تبدا 🌱</div>`}</div>`; };
const finishSheet = b => `<div class="sh-h"><b>🏆 مبروك! كمّلتي ${isTopic(b) ? "الموضوع" : "الكتاب"}</b><button class="x" data-act="close-sheet">✕</button></div>
  <div class="sh-scroll"><div class="fin">${cover(b)}<h3>${esc(b.title)}</h3><div class="mute small">${b.lessons.length} دروس · 🔥 ${streakNow()} أيام</div></div>
  <div class="mute small">الخلاصة ديالك:</div>
  ${b.lessons.map(l => `<div class="note">${esc(l.takeaway)}</div>`).join("")}</div>
  <div class="row" style="margin-top:12px"><button class="btn" data-go="discover">اختار كتاب آخر</button><button class="btn ghost" data-act="close-sheet">سد</button></div>`;

/* ---------- router ---------- */
let cur = ["today"];
const TAB = { today: "today", discover: "discover", mylib: "mylib", quotes: "quotes", profile: "profile", survey: "profile", book: "discover", lesson: null };
function go(name, arg, push = true, keepScroll) {
  saveNote(); closeSheet(); hideHl();
  const y = window.scrollY;
  if (name === "book" && cur[0] !== "book") bookTab = "about";
  cur = [name, arg];
  view.innerHTML = V[name](arg);
  if (!keepScroll) { view.classList.remove("vin"); void view.offsetWidth; view.classList.add("vin"); } // soft fade between pages
  document.body.classList.toggle("reading", name === "lesson");
  document.querySelectorAll(".tabs button").forEach(t => t.classList.toggle("on", t.dataset.go === TAB[name]));
  $("#streak").textContent = "🔥 " + streakNow();
  window.scrollTo(0, keepScroll ? y : 0);
  if (push) history.pushState({ name, arg }, "");
}
const rerender = () => go(cur[0], cur[1], false, true);
function saveNote() {
  const n = $("#note");
  if (n && cur[0] === "lesson") { const v = n.value; if (v.trim()) S.notes[cur[1]] = v; else delete S.notes[cur[1]]; save(); }
}
window.addEventListener("popstate", e => { const s = e.state || { name: "today" }; go(s.name, s.arg, false); });

/* ---------- highlights ---------- */
let pendingHl = "";
function hideHl() { const b = $("#hlbtn"); if (b) b.remove(); pendingHl = ""; }
document.addEventListener("selectionchange", () => {
  if (cur[0] !== "lesson") return;
  const sel = window.getSelection(), t = sel ? sel.toString().trim() : "";
  const inReader = sel && sel.anchorNode && sel.anchorNode.parentElement && sel.anchorNode.parentElement.closest(".reader-wrap");
  if (!t || t.length < 4 || !inReader) { if (!t) setTimeout(() => { if (!window.getSelection().toString().trim()) hideHl(); }, 300); return; }
  pendingHl = t.replace(/\s+/g, " ");
  if (!$("#hlbtn")) { const b = document.createElement("button"); b.id = "hlbtn"; b.className = "btn"; b.textContent = "✨ ظلّل واحفظ"; document.body.appendChild(b);
    b.addEventListener("mousedown", e => e.preventDefault()); b.addEventListener("touchstart", e => e.preventDefault(), { passive: false });
    b.addEventListener("pointerup", saveHl); b.addEventListener("click", saveHl); }
});
function saveHl(e) {
  if (e) e.preventDefault();
  if (!pendingHl || cur[0] !== "lesson") return;
  const k = cur[1]; S.hl[k] = S.hl[k] || [];
  if (!S.hl[k].includes(pendingHl)) S.hl[k].push(pendingHl);
  const { b } = lessonOf(k); S.lib[b.id] = S.lib[b.id] || day();
  save(); window.getSelection().removeAllRanges(); hideHl(); rerender(); toast("✨ تحفظ فالاقتباسات");
}
function toast(t) { const el = document.createElement("div"); el.className = "toast"; el.textContent = t; document.body.appendChild(el); setTimeout(() => el.remove(), 1800); }

/* ---------- events ---------- */
document.addEventListener("click", e => {
  const t = e.target.closest("[data-go],[data-open],[data-book],[data-act],[data-ans],[data-cat],[data-fav],[data-lib],[data-btab],[data-qtab],[data-qcat],[data-delhl],[data-fs],[data-theme],[data-font],[data-back],[data-quiz]");
  if (!t) return;
  const d = t.dataset;
  if (d.quiz != null) return answerQuiz(t);
  if (d.act === "update") return checkUpdate(true);
  if (d.fav) { e.stopPropagation(); S.favQ[d.fav] ? delete S.favQ[d.fav] : (S.favQ[d.fav] = day()); save(); return rerender(); }
  if (d.fs) { S.prefs.fs = Math.max(0, Math.min(FS.length - 1, S.prefs.fs + +d.fs)); save(); applyPrefs(); return sheet(aaSheet()); }
  if (d.theme) { S.prefs.theme = d.theme; save(); applyPrefs(); return sheet(aaSheet()); }
  if (d.font) { S.prefs.font = d.font; save(); applyPrefs(); return sheet(aaSheet()); }
  if (d.delhl) { const [k, j] = d.delhl.split("|"); S.hl[k].splice(+j, 1); if (!S.hl[k].length) delete S.hl[k]; save(); return rerender(); }
  if (d.back != null) return history.back();
  if (d.go) return go(d.go);
  if (d.cat != null) { disc.cat = d.cat || null; disc.q = ""; return cur[0] === "discover" ? go("discover", null, false) : go("discover"); }
  if (d.lib) { libTab = d.lib; return rerender(); }
  if (d.btab) { bookTab = d.btab; return rerender(); }
  if (d.qtab) { qTab = d.qtab; return rerender(); }
  if (d.qcat != null) { qCat = d.qcat; return rerender(); }
  if (d.ans) {
    S.answers[qi] = +d.ans; save();
    t.parentNode.querySelectorAll("button").forEach(x => x.classList.toggle("sel", x === t));
    setTimeout(() => {
      if (qi < SURVEY.length - 1) { qi++; go("survey", null, false); }
      else { S.scores = computeScores(); S.today = null; save(); go("profile"); }
    }, 220);
    return;
  }
  if (d.act) {
    const a = d.act;
    if (a === "survey") { qi = 0; return go("survey"); }
    if (a === "resurvey") { S.answers = {}; qi = 0; return go("survey"); }
    if (a === "skip") { S.skipSurvey = true; save(); return go("today"); }
    if (a === "qprev") { qi--; return go("survey", null, false); }
    if (a === "home") return go("today");
    if (a === "lib") { S.lib[d.id] ? delete S.lib[d.id] : (S.lib[d.id] = day()); save(); return rerender(); }
    if (a === "done") { markDone(d.key); saveNote(); go("lesson", d.key, false, true);
      const fb = lessonOf(d.key).b; if (bookProg(fb) === fb.lessons.length) return sheet(finishSheet(fb));
      return toast("✅ مبروك! سجّلنا القراءة"); }
    if (a === "more") { S.today = { date: day(), key: nextLesson(S.today && S.today.key) }; save(); return go("lesson", S.today.key); }
    if (a === "aa") return sheet(aaSheet());
    if (a === "week") return sheet(weekSheet());
    if (a === "close-sheet") return closeSheet();
    if (a === "quotes-sheet") { const { b } = lessonOf(cur[1]); const my = b.lessons.flatMap((_, i) => S.hl[b.id + ":" + i] || []);
      return sheet(`<div class="sh-h"><b>💬 اقتباسات: ${esc(b.title)}</b><button class="x" data-act="close-sheet">✕</button></div>
        <div class="sh-scroll">${(b.quotes || []).map((q, i) => qCard(q, b, b.id + "#" + i)).join("") || `<p class="mute">ما كاينينش اقتباسات لهاد الكتاب مازال.</p>`}
        ${my.length ? `<h2>✨ تظليلاتي</h2>` + my.map(t => `<div class="hlrow"><mark>${esc(t)}</mark></div>`).join("") : ""}</div>`); }
  }
  if (d.open) return go("lesson", d.open);
  if (d.book) return go("book", d.book);
});
document.addEventListener("input", e => {
  if (e.target.id === "note") { clearTimeout(window._nt); window._nt = setTimeout(saveNote, 400); }
  if (e.target.id === "q") { disc.q = e.target.value; clearTimeout(window._qt); window._qt = setTimeout(() => {
    const pos = e.target.selectionStart; go("discover", null, false, true); const i = $("#q"); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }, 250); }
});
document.addEventListener("change", e => { if (e.target.id === "rOn" || e.target.id === "rTime") setRemind(); });

applyPrefs();
history.replaceState({ name: "today" }, "");
go("today", null, false);
scheduleReminders();
document.addEventListener("visibilitychange", () => { if (!document.hidden && cur[0] === "today") go("today", null, false); });
const CapApp = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.App;
if (CapApp) CapApp.addListener("backButton", () => { if ($("#sheet")) return closeSheet(); if (cur[0] === "today") CapApp.exitApp(); else history.back(); });

/* ---------- over-the-air updates (GitHub Pages) ---------- */
const Up = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.CapacitorUpdater;
const vnum = v => String(v).split(".").map(n => parseInt(n, 10) || 0);
const newer = (a, b) => { const x = vnum(a), y = vnum(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
function banner(html) {
  let el = $("#upd");
  if (!el) { el = document.createElement("div"); el.id = "upd"; document.body.appendChild(el); }
  el.innerHTML = html; return el;
}
const APK_URL = (window.WAI_UPDATE_URL || "") + "Wai.apk";
const noUpd = () => { const el = $("#upd"); if (el) el.remove(); };
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);
// manual = the user pressed the button in the profile page, so always show a result
async function checkUpdate(manual) {
  if (!window.WAI_UPDATE_URL) return;
  if (!Up) { if (manual) location.reload(); return; } // web: sw.js is network-first
  let v;
  if (manual) banner("<span>⏳ كنقلّبو على تحديث…</span>");
  try {
    const r = await within(fetch(WAI_UPDATE_URL + "version.json?t=" + Date.now(), { cache: "no-store" }), 15000);
    if (!r.ok) throw new Error("HTTP " + r.status);
    v = await r.json();
  } catch (e) {
    if (manual) { banner(`<span>⚠️ ما قدرناش نوصلو للإنترنت (${esc(e.message || e)})</span>`); setTimeout(noUpd, 5000); }
    return;
  }
  if (!newer(v.version, WAI_VERSION)) { if (manual) { banner(`<span>✅ عندك آخر نسخة (${esc(WAI_VERSION)})</span>`); setTimeout(noUpd, 3500); } return; }
  try {
    banner(`<span>⬇️ جارٍ تحميل التحديث ${esc(v.version)}…</span>`);
    const b = await within(Up.download({ url: WAI_UPDATE_URL + v.file, version: v.version }), 90000);
    await Up.next({ id: b.id });
    const el = banner(`<span>✨ تحديث جديد ${esc(v.version)}${v.notes ? ": " + esc(v.notes) : ""}</span><button class="btn">تطبيق الآن</button>`);
    el.querySelector("button").onclick = () => Up.set({ id: b.id });
  } catch (e) { // the full APK always carries the latest content
    banner(`<span>⚠️ التحديث ${esc(v.version)} ما تحمّلش (${esc(e.message || e)})</span><a class="btn" href="${APK_URL}">حمّل APK</a>`);
  }
}
if (Up) { Up.notifyAppReady(); setTimeout(checkUpdate, 1500); }

/* ---------- web / iPhone (PWA) ---------- */
if (!window.Capacitor && "serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}
})();
