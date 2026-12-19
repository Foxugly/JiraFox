// node build.mjs : contrôle les cas et écrit index.html (un seul fichier, sans dépendance externe).
import { readFileSync, writeFileSync } from "node:fs";
import { CAS, S } from "./cas.mjs";

const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const esc = (s) => String(s)
  .replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
  .replace(/ ([:;?!%»])/g, "\u00a0$1").replace(/« /g, "«\u00a0");
const COL = { P: "#2f7de1", A: "#f0a202", d: "#2e9d5b", n: "#e07a1f", todo: "#8a94a6", doing: "#4a8fe0", done: "#2e9d5b" };
const ORDER = [Object.keys(S), ["P", "A"], ["d", "n"], ["DN", "AC", "TS", "RV", "BL", "IP", "TD", "BA"]];
const TETES = ["Statut à l'entrée", "Origine", "Résultat", "Statut à la fin"];
const NOMS = { P: "Prévus au début", A: "Ajoutés en cours", d: "Terminés", n: "Non terminés" };
const middle = (c) => c === 1 || c === 2;
const label = (c, k) => (middle(c) ? NOMS[k] : S[k][0]);
const color = (c, k) => (middle(c) ? COL[k] : COL[S[k][1]]);
const sum = (gs, f = () => true) => gs.filter(f).reduce((t, g) => t + g[4], 0);

function flowsOf(gs) {
  const m = new Map();
  for (const [e, o, r, f, n] of gs) {
    const path = [e, o, r === "r" ? "n" : r, f];
    for (let c = 0; c < 3; c++) {
      const k = [c, path[c], path[c + 1]].join("|");
      m.set(k, (m.get(k) || 0) + n);
    }
  }
  const rank = (c, k) => ORDER[c].indexOf(k);
  return [...m].map(([k, n]) => { const [c, a, b] = k.split("|"); return { c: +c, a, b, n }; })
    .sort((p, q) => p.c - q.c || rank(p.c, p.a) - rank(q.c, q.a) || rank(p.c + 1, p.b) - rank(q.c + 1, q.b));
}

function sankey(gs, nom) {
  const W = 1040, H = 400, TOP = 34, NW = 14, PAD = 24, X = [214, 426, 636, 806], room = H - TOP - 10;
  const flows = flowsOf(gs), total = sum(gs), r = (v) => v.toFixed(1);
  const nodes = ORDER.map((keys, c) => keys.map((k) => {
    const n = flows.filter((f) => (c < 3 ? f.c === c && f.a === k : f.c === 2 && f.b === k)).reduce((t, f) => t + f.n, 0);
    return { c, k, n, out: 0, in: 0 };
  }).filter((x) => x.n));
  const scale = (room - PAD * (Math.max(...nodes.map((l) => l.length)) - 1)) / total;
  for (const l of nodes) {
    let y = TOP + (room - total * scale - PAD * (l.length - 1)) / 2;
    for (const nd of l) { nd.y = y; nd.h = nd.n * scale; y += nd.h + PAD; }
  }
  const find = (c, k) => nodes[c].find((x) => x.k === k);
  let defs = "", paths = "";
  flows.forEach((f, i) => {
    const s = find(f.c, f.a), t = find(f.c + 1, f.b), h = f.n * scale;
    const x0 = X[f.c] + NW, x1 = X[f.c + 1], m = (x0 + x1) / 2, y0 = s.y + s.out, y1 = t.y + t.in;
    s.out += h; t.in += h;
    const id = `g-${nom}-${i}`;
    const tip = `${label(f.c, f.a)} → ${label(f.c + 1, f.b)} : ${f.n} ticket${f.n > 1 ? "s" : ""}`;
    defs += `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x0}" x2="${x1}" y1="0" y2="0"><stop stop-color="${color(f.c, f.a)}"/><stop offset="1" stop-color="${color(f.c + 1, f.b)}"/></linearGradient>`;
    paths += `<path fill="url(#${id})" data-tip="${esc(tip)}" d="M${x0} ${r(y0)}C${m} ${r(y0)} ${m} ${r(y1)} ${x1} ${r(y1)}V${r(y1 + h)}C${m} ${r(y1 + h)} ${m} ${r(y0 + h)} ${x0} ${r(y0 + h)}Z"/>`;
  });
  const rects = nodes.flat().map((n) => {
    const left = n.c === 0;
    return `<rect x="${X[n.c]}" y="${r(n.y)}" width="${NW}" height="${r(n.h)}" rx="2" fill="${color(n.c, n.k)}"/>` +
      `<text x="${left ? X[0] - 8 : X[n.c] + NW + 8}" y="${r(n.y + n.h / 2 + 5)}"${left ? ' text-anchor="end"' : ""}>${label(n.c, n.k)} (${n.n})</text>`;
  }).join("");
  const tetes = TETES.map((t, c) => `<text class="tete" x="${c ? X[c] : X[0] + NW}" y="14"${c ? "" : ' text-anchor="end"'}>${t}</text>`).join("");
  return `<div class="sankey"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Diagramme de Sankey, ${total} tickets"><defs>${defs}</defs>${paths}${rects}${tetes}</svg></div>`;
}

const table = (gs) => `<details class="ecran small mt-2"><summary>Voir les chiffres en tableau</summary>
<table class="table table-sm mt-2 mb-0"><thead><tr><th>De</th><th>Vers</th><th class="text-end">Tickets</th></tr></thead><tbody>${
  flowsOf(gs).map((f) => `<tr><td>${label(f.c, f.a)}</td><td>${label(f.c + 1, f.b)}</td><td class="text-end">${f.n}</td></tr>`).join("")
}</tbody></table></details>`;
const liste = (t, l) => `<h3 class="h6 fw-bold mt-3">${t}</h3><ul class="mb-0">${l.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;

// Contrôles, puis les totaux de chaque cas pour relire les textes.
const num = (id) => {
  const i = CAS.findIndex((c) => c.id === id);
  if (i < 0) throw Error("cas inconnu : " + id);
  return i + 1;
};
for (const c of CAS) {
  const g = c.groupes;
  for (const [e, o, r, f, n] of g) {
    if (!S[e] || !S[f] || !"PA".includes(o) || !"dnr".includes(r) || !(n > 0)) throw Error("groupe invalide : " + c.id);
    if ((r === "d") !== (f === "DN")) throw Error("terminé ≠ Done : " + c.id);
  }
  num(c.comparer[0]);
  const t = sum(g), d = sum(g, (x) => x[2] === "d"), pc = (a, b) => (b ? Math.round((100 * a) / b) + "%" : "-");
  const part = (k) => { const a = sum(g, (x) => x[1] === k && x[2] === "d"), b = sum(g, (x) => x[1] === k); return `${k} ${a}/${b} (${pc(a, b)})`; };
  const by = (i) => Object.keys(S).map((k) => [k, sum(g, (x) => x[i] === k)]).filter((x) => x[1]).map((x) => x.join("")).join(" ");
  console.log(`${num(c.id)} ${c.id}: finis ${d}/${t} (${pc(d, t)}) | ${part("P")} | ${part("A")}, part ajoutée ${pc(sum(g, (x) => x[1] === "A"), t)} | non finis ${t - d} | entrée ${by(0)} | fin ${by(3)} | retirés ${sum(g, (x) => x[2] === "r")}`);
}

const fiche = (c, i) => {
  const n = i + 1, ret = sum(c.groupes, (g) => g[2] === "r"), autre = num(c.comparer[0]);
  return `<article class="vue cas" id="cas-${n}">
<div class="card shadow-sm mb-3"><div class="card-body">
<h2 class="h4">Cas ${n}</h2>
<p class="mb-1"><strong>L'équipe${"\u00a0"}:</strong> ${esc(c.equipe)}</p>
<p><strong>Fait connu${"\u00a0"}:</strong> ${esc(c.fait)}</p>
${sankey(c.groupes, n)}
<p class="small text-secondary mb-0">${sum(c.groupes)} tickets au total. Retirés du sprint${"\u00a0"}: ${ret}${ret ? " (compris dans «\u00a0Non terminés\u00a0»)" : ""}.</p>
${table(c.groupes)}
<div class="imprime mt-2"><strong>Votre diagnostic${"\u00a0"}:</strong><div class="lignes"></div><div class="lignes"></div></div>
<div class="ecran mt-3"><label class="form-label fw-semibold" for="rep-${n}">Que s'est-il passé dans ce sprint${"\u00a0"}?</label>
<textarea class="form-control" id="rep-${n}" rows="3" placeholder="Votre diagnostic et les indices qui vous y mènent"></textarea>
<details class="mt-3"><summary>Un indice</summary><p class="mt-2 mb-0">${esc(c.indice)}</p></details>
<button type="button" class="btn btn-primary mt-3" data-solution aria-expanded="false" aria-controls="sol-${n}">Voir la solution</button></div>
</div></div>
<section class="solution card shadow-sm mb-3" id="sol-${n}"><div class="card-body">
<p class="text-secondary mb-1">Cas ${n}, solution</p><h2 class="h4">${esc(c.titre)}</h2>
<p class="mb-0">${esc(c.contexte)}</p>
<div class="row"><div class="col-md-6">${liste("Ce que le diagramme prouve", c.prouve)}${liste("Ce qu'il suggère", c.suggere)}${liste("À vérifier ailleurs", c.verifier)}</div>
<div class="col-md-6">${liste("Questions à poser à l'équipe", c.questions)}${liste("Actions possibles", c.actions)}</div></div>
<div class="alert alert-light border mt-3 mb-0"><strong>À comparer avec le <a href="#cas-${autre}">cas ${autre}</a>${"\u00a0"}:</strong> ${esc(c.comparer[1])}</div>
<div class="ecran mt-3"><span class="me-2">Aviez-vous trouvé${"\u00a0"}?</span><div class="btn-group" role="group" aria-label="Aviez-vous trouvé ?">
<button type="button" class="btn btn-outline-success" data-note="oui">Oui</button><button type="button" class="btn btn-outline-secondary" data-note="presque">En partie</button><button type="button" class="btn btn-outline-danger" data-note="non">Non</button></div></div>
</div></section>
<nav class="ecran d-flex justify-content-between mb-4" aria-label="Cas précédent et suivant"><a class="btn btn-outline-secondary" href="#${i ? "cas-" + i : "intro"}">Précédent</a>${
  CAS[i + 1] ? `<a class="btn btn-outline-primary" href="#cas-${n + 1}">Cas suivant</a>` : `<a class="btn btn-outline-primary" href="#intro">Retour à l'introduction</a>`}</nav>
</article>`;
};

const exemple = [["TD","P","d","DN",8],["IP","P","d","DN",2],["TD","P","n","IP",3],["TD","P","n","TD",2],["TD","A","d","DN",3],["TD","A","n","TS",2]];
const points = (tag, l) => `<${tag} class="mb-0">${l.map(([t, x]) => `<li>${t ? `<strong>${esc(t + " :")}</strong> ` : ""}${esc(x)}</li>`).join("")}</${tag}>`;
const intro = `<article class="vue" id="intro"><div class="card shadow-sm mb-4"><div class="card-body">
<h1 class="h3">Lire un sprint dans un diagramme de Sankey</h1>
<p>${CAS.length} sprints à diagnostiquer. Regardez le diagramme, écrivez ce qui s'est passé selon vous, puis ouvrez la solution. Les équipes et les chiffres sont fictifs.</p>
${sankey(exemple, "intro")}
<div class="row"><div class="col-md-6"><h2 class="h5 mt-3">Les quatre colonnes</h2>${points("ol", [
  ["Statut à l'entrée", "l'état du ticket au début du sprint, ou au moment de son ajout."],
  ["Origine", "prévu au début, ou ajouté en cours de sprint."],
  ["Résultat", "terminé ou non. « Non terminés » comprend aussi les tickets retirés du sprint."],
  ["Statut à la fin", "l'état du ticket à la fin du sprint."]])}
<p class="mt-2 mb-0">L'épaisseur d'un ruban est un nombre de tickets. Les statuts des exercices, dans l'ordre${"\u00a0"}: To Analyse, To Do, In Progress, In Review, In Test, Waiting for acceptance, Done. Un ticket peut aussi être Blocked.</p></div>
<div class="col-md-6"><h2 class="h5 mt-3">Une méthode en quatre questions</h2>${points("ol", [
  ["", "Les tickets étaient-ils prêts, ou déjà commencés, en entrant ?"],
  ["", "Quelle part du sprint a été ajoutée en route ?"],
  ["", "Le prévu est-il terminé ? Et les ajouts ?"],
  ["", "Où s'arrêtent les tickets non terminés ?"]])}</div></div>
<h2 class="h5 mt-3">Ce que le diagramme ne dit pas</h2>${points("ul", [
  ["Le temps", "ni les durées, ni les allers-retours, ni le nombre de tickets en cours un jour donné."],
  ["La taille", "un petit ticket compte autant qu'un gros."],
  ["Le parcours d'un ticket", "les rubans se mélangent à chaque colonne. Sans la liste des tickets, on ne peut pas toujours relier un statut de fin à « Prévus » ou « Ajoutés »."],
  ["La cause", "le diagramme donne une hypothèse, à confirmer en parlant avec l'équipe."]])}
<a class="ecran btn btn-primary mt-3" href="#cas-1">Commencer le cas 1</a>
</div></div></article>`;

const html = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Lire un sprint en Sankey</title>
<style>${read("vendor/bootstrap.min.css").replace(/\/\*# sourceMappingURL.*?\*\//, "")}</style>
<style>${read("style.css")}</style></head><body>
<header class="ecran bg-white border-bottom mb-4"><div class="container-xl py-3 d-flex flex-wrap gap-2 align-items-center justify-content-between">
<a class="h5 mb-0 text-decoration-none text-body" href="#intro">Lire un sprint en Sankey</a>
<div class="d-flex flex-wrap gap-2"><button type="button" class="btn btn-outline-secondary btn-sm" id="effacer">Effacer mes réponses</button><button type="button" class="btn btn-outline-primary btn-sm" id="imprimer">Imprimer ou créer un PDF</button></div></div></header>
<div class="container-xl"><div class="row"><aside class="col-lg-3 mb-3"><div id="cote"><p class="small mb-1" id="score"></p><div class="progress mb-3" style="height:6px"><div class="progress-bar" id="barre"></div></div>
<nav class="list-group" id="menu" aria-label="Cas"><a class="list-group-item list-group-item-action py-1" href="#intro">Introduction</a>${
  CAS.map((c, i) => `<a class="list-group-item list-group-item-action py-1" href="#cas-${i + 1}"><span>Cas ${i + 1}</span><span data-mark="cas-${i + 1}"></span></a>`).join("")}</nav></div></aside>
<main class="col-lg-9">${intro}${CAS.map(fiche).join("\n")}</main></div></div>
<div id="bulle" class="bg-dark text-white rounded px-2 py-1 small" hidden></div>
<script>${read("app.js")}</script></body></html>`;
writeFileSync(new URL("index.html", import.meta.url), html);
