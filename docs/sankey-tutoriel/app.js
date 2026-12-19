{
  const $$ = (s, r = document) => [...r.querySelectorAll(s)], KEY = "sankey-tutoriel-v1";
  let store = {};
  try { store = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch {} };
  const marks = { oui: "✓", presque: "≈", non: "✗" };
  const names = $$(".vue").map((v) => v.id);

  function paint() {
    let seen = 0, ok = 0;
    $$(".cas").forEach((c) => {
      const note = (store[c.id] || {}).note;
      if (note) seen++;
      if (note === "oui") ok++;
      document.querySelector(`[data-mark="${c.id}"]`).textContent = marks[note] || "";
      $$("[data-note]", c).forEach((b) => {
        b.classList.toggle("active", b.dataset.note === note);
        b.setAttribute("aria-pressed", String(b.dataset.note === note));
      });
    });
    const total = $$(".cas").length;
    document.getElementById("score").textContent = `${seen} / ${total} cas faits, dont ${ok} trouvé${ok > 1 ? "s" : ""}`;
    document.getElementById("barre").style.width = (100 * seen) / total + "%";
  }
  function show() {
    const id = names.includes(location.hash.slice(1)) ? location.hash.slice(1) : names[0];
    $$(".vue").forEach((v) => v.classList.toggle("cachee", v.id !== id));
    $$("#menu a").forEach((a) => {
      const on = a.hash === "#" + id;
      a.classList.toggle("active", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    window.scrollTo(0, 0);
  }
  function reveal(c, open) {
    c.querySelector(".solution").classList.toggle("cachee", !open);
    const b = c.querySelector("[data-solution]");
    b.textContent = open ? "Masquer la solution" : "Voir la solution";
    b.setAttribute("aria-expanded", String(open));
  }
  $$(".cas").forEach((c) => {
    const area = c.querySelector("textarea");
    area.value = (store[c.id] || {}).texte || "";
    area.addEventListener("input", () => { store[c.id] = { ...store[c.id], texte: area.value }; save(); });
    reveal(c, false);
    c.querySelector("[data-solution]").addEventListener("click", () => {
      const open = c.querySelector(".solution").classList.contains("cachee");
      reveal(c, open);
      if (open) c.querySelector(".solution").scrollIntoView({ block: "start" });
    });
    $$("[data-note]", c).forEach((b) => b.addEventListener("click", () => {
      store[c.id] = { ...store[c.id], note: b.dataset.note };
      save(); paint();
    }));
  });
  document.getElementById("imprimer").addEventListener("click", () => window.print());
  document.getElementById("effacer").addEventListener("click", () => {
    if (!confirm("Effacer toutes vos réponses ?")) return;
    store = {}; save();
    $$(".cas").forEach((c) => { c.querySelector("textarea").value = ""; reveal(c, false); });
    paint();
  });
  const tip = document.getElementById("bulle");
  $$("path[data-tip]").forEach((p) => {
    p.addEventListener("pointermove", (e) => {
      tip.textContent = p.dataset.tip;
      tip.hidden = false;
      tip.style.left = Math.max(8, Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8)) + "px";
      tip.style.top = e.clientY + 18 + "px";
    });
    p.addEventListener("pointerleave", () => { tip.hidden = true; });
  });
  addEventListener("hashchange", show);
  show(); paint();
}
