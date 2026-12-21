"use strict";
const $ = (s) => document.querySelector(s);
const store = {
  get(k, d) { try { const v = localStorage.getItem("bv_" + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { localStorage.setItem("bv_" + k, JSON.stringify(v)); }
};
let tasks = store.get("tasks", []);
let notes = store.get("notes", []);
let reminders = store.get("reminders", []);
let chat = store.get("chat", []);
let settings = Object.assign({ theme: "auto", endpoint: "", voice: "", speak: true }, store.get("settings", {}));
const saveSettings = () => store.set("settings", settings);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const fmt = (ms) => new Date(ms).toLocaleString("tr-TR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function toast(msg, ms = 4000) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), ms);
}
function setStatus(s) { $("#status").textContent = s; }

/* ---------- Tema ---------- */
function applyTheme() {
  document.documentElement.setAttribute("data-theme", settings.theme);
  const dark = settings.theme === "dark" || (settings.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.querySelector('meta[name="theme-color"]').content = dark ? "#0B1230" : "#F5F3FF";
}

/* ---------- Sekmeler ---------- */
document.querySelectorAll("nav button").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("nav button").forEach((x) => x.classList.toggle("on", x === b));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === "tab-" + b.dataset.tab));
}));

/* ---------- Sesli cevap ---------- */
const synth = window.speechSynthesis;
let voices = [];
function loadVoices() {
  if (!synth) { $("#voiceHint").textContent = "Bu tarayıcı sesli cevabı desteklemiyor."; return; }
  voices = synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith("tr"));
  const sel = $("#voiceSel");
  sel.textContent = "";
  const d = el("option", "", "Varsayılan Türkçe ses"); d.value = ""; sel.appendChild(d);
  voices.forEach((v) => { const o = el("option", "", v.name); o.value = v.name; sel.appendChild(o); });
  sel.value = settings.voice;
  $("#voiceHint").textContent = voices.length ? "" : "Türkçe ses bulunamadı. Telefon ayarlarından Metinden konuşmaya bölümüne Türkçe ekleyin.";
}
if (synth) { synth.onvoiceschanged = loadVoices; }

function speak(text) {
  if (!synth || !settings.speak) return;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "tr-TR";
  const v = voices.find((x) => x.name === settings.voice);
  if (v) u.voice = v;
  u.onstart = () => { $("#stopSpeak").hidden = false; setStatus("Konuşuyor…"); };
  u.onend = u.onerror = () => { $("#stopSpeak").hidden = true; setStatus("Hazır"); };
  synth.speak(u);
}
$("#stopSpeak").addEventListener("click", () => { synth && synth.cancel(); $("#stopSpeak").hidden = true; setStatus("Hazır"); });

/* ---------- Ses tanıma ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, listening = false;
function setListening(on) {
  listening = on;
  $("#mascot").classList.toggle("listening", on);
  $("#micBtn").classList.toggle("rec", on);
  $("#micBtn").textContent = on ? "⏹" : "🎤";
  setStatus(on ? "Mikrofon açık, dinliyorum" : "Hazır");
}
function toggleMic() {
  if (!SR) { toast("Bu tarayıcı ses tanımayı desteklemiyor. Android'de Chrome kullanın."); return; }
  if (listening) { rec && rec.stop(); return; }
  synth && synth.cancel();
  rec = new SR();
  rec.lang = "tr-TR";
  rec.interimResults = true;
  rec.continuous = false;
  let finalText = "";
  rec.onstart = () => setListening(true);
  rec.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
    }
    $("#partial").textContent = interim || finalText;
  };
  rec.onerror = (e) => {
    const m = {
      "not-allowed": "Mikrofon izni verilmedi. Tarayıcı site ayarlarından mikrofona izin verin.",
      "service-not-allowed": "Ses tanıma servisi kullanılamıyor.",
      "no-speech": "Sizi duyamadım, tekrar dener misiniz?",
      "audio-capture": "Mikrofon bulunamadı.",
      "network": "Ses tanıma için internet bağlantısı gerekir."
    };
    if (e.error !== "aborted") toast(m[e.error] || "Ses tanıma hatası: " + e.error);
  };
  rec.onend = () => {
    setListening(false);
    $("#partial").textContent = "";
    if (finalText.trim()) handleUser(finalText.trim());
  };
  try { rec.start(); } catch (e) { toast("Mikrofon başlatılamadı."); }
}
$("#micBtn").addEventListener("click", toggleMic);

/* ---------- Sohbet ---------- */
function renderChat() {
  const box = $("#messages");
  box.textContent = "";
  chat.forEach((m) => box.appendChild(el("div", "msg " + (m.role === "user" ? "user" : "bot") + (m.err ? " err" : ""), m.text)));
  box.scrollTop = box.scrollHeight;
}
function pushChat(role, text, err) {
  chat.push({ role, text, err: !!err });
  chat = chat.slice(-60);
  store.set("chat", chat);
  renderChat();
}
function botSay(text) { pushChat("assistant", text); speak(text); }

function buildContext() {
  const open = tasks.filter((t) => !t.done).map((t) => t.title).join("; ") || "yok";
  return "Şu an: " + new Date().toLocaleString("tr-TR", { dateStyle: "full", timeStyle: "short" }) + ". Açık görevler: " + open + ".";
}
let busy = false;
async function askAI() {
  if (!settings.endpoint) {
    pushChat("assistant", "Yapay zekâ sunucusu ayarlanmamış. Ayarlar bölümüne Worker adresinizi girin.", true);
    return;
  }
  busy = true; setStatus("Düşünüyor…");
  const typing = el("div", "msg bot", "…");
  $("#messages").appendChild(typing);
  $("#messages").scrollTop = 1e9;
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), 60000);
  try {
    const msgs = chat.filter((m) => !m.err).slice(-20).map((m) => ({ role: m.role === "user" ? "user" : "assistant", content: m.text }));
    const res = await fetch(settings.endpoint.replace(/\/+$/, ""), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: msgs, context: buildContext() }),
      signal: ctl.signal
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Sunucu hata verdi (" + res.status + ").");
    if (!data.reply) throw new Error("Sunucudan geçerli cevap gelmedi.");
    botSay(data.reply);
  } catch (e) {
    const msg = e.name === "AbortError" ? "Sunucu zamanında yanıt vermedi."
      : e instanceof TypeError ? "Yapay zekâ sunucusuna ulaşılamıyor. İnternetinizi ve sunucu adresini kontrol edin."
      : e.message;
    pushChat("assistant", "⚠️ " + msg, true);
  } finally {
    clearTimeout(to); busy = false; setStatus("Hazır");
  }
}
function handleUser(text) {
  pushChat("user", text);
  const l = text.toLocaleLowerCase("tr-TR");
  if (l.startsWith("görev ekle")) {
    const t = text.slice(10).replace(/^[\s:,]+/, "");
    if (!t) return botSay("Hangi görevi ekleyeyim?");
    tasks.unshift({ id: uid(), title: t, done: false }); store.set("tasks", tasks); renderTasks();
    return botSay("Tamamdır, \"" + t + "\" görevini ekledim.");
  }
  if (l.startsWith("not al")) {
    const t = text.slice(6).replace(/^[\s:,]+/, "");
    if (!t) return botSay("Ne yazayım?");
    notes.unshift({ id: uid(), title: t.slice(0, 30), body: t, at: Date.now() }); store.set("notes", notes); renderNotes();
    return botSay("Notunuzu kaydettim.");
  }
  askAI();
}
$("#chatForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("#chatInput").value.trim();
  if (!v || busy) return;
  $("#chatInput").value = "";
  handleUser(v);
});
document.querySelectorAll(".chip[data-q]").forEach((c) => c.addEventListener("click", () => { if (!busy) handleUser(c.dataset.q); }));

/* ---------- Görevler ---------- */
function renderTasks() {
  const ul = $("#taskList"); ul.textContent = "";
  if (!tasks.length) { const li = el("li", "", "Henüz görev yok."); ul.appendChild(li); return; }
  [...tasks].sort((a, b) => a.done - b.done).forEach((t) => {
    const li = el("li", t.done ? "done" : "");
    const chk = el("button", "", t.done ? "✅" : "⬜"); chk.setAttribute("aria-label", "Tamamlandı olarak işaretle");
    chk.onclick = () => { t.done = !t.done; store.set("tasks", tasks); renderTasks(); };
    const tx = el("div", "t"); tx.appendChild(el("b", "", t.title));
    const del = el("button", "", "🗑️"); del.setAttribute("aria-label", "Sil");
    del.onclick = () => { tasks = tasks.filter((x) => x.id !== t.id); store.set("tasks", tasks); renderTasks(); };
    li.append(chk, tx, del); ul.appendChild(li);
  });
}
$("#taskForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("#taskInput").value.trim(); if (!v) return;
  tasks.unshift({ id: uid(), title: v, done: false }); store.set("tasks", tasks);
  $("#taskInput").value = ""; renderTasks();
});

/* ---------- Notlar ---------- */
function renderNotes() {
  const ul = $("#noteList"); ul.textContent = "";
  if (!notes.length) { ul.appendChild(el("li", "", "Not yok.")); return; }
  notes.forEach((n) => {
    const li = el("li"); const tx = el("div", "t");
    tx.appendChild(el("b", "", n.title)); if (n.body) tx.appendChild(el("small", "", n.body));
    const del = el("button", "", "🗑️"); del.setAttribute("aria-label", "Sil");
    del.onclick = () => { notes = notes.filter((x) => x.id !== n.id); store.set("notes", notes); renderNotes(); };
    li.append(tx, del); ul.appendChild(li);
  });
}
$("#noteForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const t = $("#noteTitle").value.trim(), b = $("#noteBody").value.trim();
  if (!t && !b) return;
  notes.unshift({ id: uid(), title: t || b.slice(0, 30), body: b, at: Date.now() });
  store.set("notes", notes); $("#noteTitle").value = ""; $("#noteBody").value = ""; renderNotes();
});

/* ---------- Hatırlatıcılar ---------- */
function renderReminders() {
  const ul = $("#remList"); ul.textContent = "";
  if (!reminders.length) { ul.appendChild(el("li", "", "Hatırlatıcı yok.")); return; }
  [...reminders].sort((a, b) => a.time - b.time).forEach((r) => {
    const li = el("li"); const tx = el("div", "t");
    tx.appendChild(el("b", "", r.title));
    tx.appendChild(el("small", "", fmt(r.time) + (r.fired ? " (gösterildi)" : "")));
    const del = el("button", "", "🗑️"); del.setAttribute("aria-label", "Sil");
    del.onclick = () => { reminders = reminders.filter((x) => x.id !== r.id); store.set("reminders", reminders); renderReminders(); };
    li.append(tx, del); ul.appendChild(li);
  });
}
function updateRemHint() {
  const n = "Notification" in window ? Notification.permission : "yok";
  $("#remHint").textContent = n === "granted"
    ? "Hatırlatıcılar uygulama açıkken ya da arka planda yaşıyorken bildirim olarak gelir. Uygulama tamamen kapatılırsa zamanında gelmeyebilir."
    : "Bildirim izni verilmedi. Ayarlar > Bildirim izni ver. İzin olmadan yalnızca uygulama açıkken ekranda uyarı görürsünüz.";
}
async function notifyUser(title) {
  toast("⏰ " + title, 10000);
  if (settings.speak) speak("Hatırlatma: " + title);
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const opts = { body: title, icon: "icon-192.png", badge: "icon-192.png", vibrate: [200, 100, 200] };
      if (reg) reg.showNotification("Bay Vadettin hatırlatıyor", opts); else new Notification("Bay Vadettin hatırlatıyor", opts);
    } catch (e) { /* bildirim gösterilemedi */ }
  }
}
function checkReminders() {
  const now = Date.now(); let changed = false;
  reminders.forEach((r) => { if (!r.fired && r.time <= now) { r.fired = true; changed = true; notifyUser(r.title); } });
  if (changed) { store.set("reminders", reminders); renderReminders(); }
}
$("#remForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = $("#remTitle").value.trim(), tv = $("#remTime").value;
  if (!title || !tv) { toast("Başlık ve zaman girin."); return; }
  const time = new Date(tv).getTime();
  if (isNaN(time) || time <= Date.now()) { toast("Geçmiş bir zaman seçtiniz."); return; }
  if ("Notification" in window && Notification.permission === "default") { await Notification.requestPermission(); updateRemHint(); }
  reminders.push({ id: uid(), title, time, fired: false }); store.set("reminders", reminders);
  $("#remTitle").value = ""; $("#remTime").value = ""; renderReminders();
});
setInterval(checkReminders, 5000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkReminders(); });

/* ---------- Ayarlar ---------- */
$("#theme").value = settings.theme;
$("#theme").addEventListener("change", (e) => { settings.theme = e.target.value; saveSettings(); applyTheme(); });
$("#endpoint").value = settings.endpoint;
$("#saveEndpoint").addEventListener("click", () => { settings.endpoint = $("#endpoint").value.trim(); saveSettings(); toast("Kaydedildi."); });
$("#speakToggle").checked = settings.speak;
$("#speakToggle").addEventListener("change", (e) => { settings.speak = e.target.checked; saveSettings(); if (!settings.speak && synth) synth.cancel(); });
$("#voiceSel").addEventListener("change", (e) => { settings.voice = e.target.value; saveSettings(); });
$("#testVoice").addEventListener("click", () => { const s = settings.speak; settings.speak = true; speak("Merhaba, ben Bay Vadettin. Sesim böyle."); settings.speak = s; });
$("#notifBtn").addEventListener("click", async () => {
  if (!("Notification" in window)) { toast("Bu tarayıcı bildirimleri desteklemiyor."); return; }
  const r = await Notification.requestPermission();
  toast(r === "granted" ? "Bildirim izni verildi." : "Bildirim izni verilmedi."); updateRemHint();
});
$("#wipe").addEventListener("click", async () => {
  if (!confirm("Görevler, notlar, hatırlatıcılar, sohbet ve ayarlar kalıcı olarak silinecek. Emin misiniz?")) return;
  Object.keys(localStorage).filter((k) => k.startsWith("bv_")).forEach((k) => localStorage.removeItem(k));
  tasks = []; notes = []; reminders = []; chat = [];
  settings = { theme: "auto", endpoint: "", voice: "", speak: true };
  synth && synth.cancel();
  location.reload();
});

/* ---------- Başlangıç ---------- */
applyTheme();
loadVoices();
if (!chat.length) chat.push({ role: "assistant", text: "Merhaba! Ben Bay Vadettin, kişisel asistanınız. Bugün size nasıl yardımcı olabilirim?" });
renderChat(); renderTasks(); renderNotes(); renderReminders(); updateRemHint(); checkReminders();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
