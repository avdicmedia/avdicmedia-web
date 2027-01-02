// Admin panel za avdicmedia.ba / .com
//
// Prijava ide lozinkom iz ADMIN_LOZINKA. Ako ta varijabla nije postavljena,
// panel se ne uključuje — nema zadane lozinke, namjerno.
// Sesija je potpisan kolačić (HMAC), bez baze i bez vanjskih biblioteka.
//
// Upiti se pišu u .data/upiti.jsonl, jedan po redu. Mail i dalje ide kao prije,
// pa je pošta rezervna kopija ako se fajl izgubi pri objavi.

const fs = require("fs"), path = require("path"), crypto = require("crypto");

const KORIJEN = path.join(__dirname, "public");
const DATA = path.join(__dirname, ".data");
const UPITI = path.join(DATA, "upiti.jsonl");
const STANJA = ["novo", "javili smo se", "u radu", "dobiveno", "odbijeno"];
const TRAJANJE = 12 * 60 * 60 * 1000;
const DOMENA = { bs: "https://avdicmedia.ba/", en: "https://avdicmedia.com/" };

const ukljucen = () => !!(process.env.ADMIN_LOZINKA || "").trim();
const TAJNA = (process.env.ADMIN_TAJNA || "").trim() || crypto.randomBytes(32).toString("hex");

// ======================================================== pohrana upita
const osiguraj = () => { try { fs.mkdirSync(DATA, { recursive: true }); } catch (e) {} };

function sacuvajUpit(u) {
  try {
    osiguraj();
    const red = Object.assign({ id: crypto.randomUUID(), kad: new Date().toISOString(), stanje: "novo", biljeska: "" }, u);
    fs.appendFileSync(UPITI, JSON.stringify(red) + "\n", "utf8");
    return red.id;
  } catch (e) { console.error("Upit nije zapisan:", e && e.message); return null; }
}

const citaj = () => {
  try {
    return fs.readFileSync(UPITI, "utf8").split("\n").filter(Boolean)
      .map(r => { try { return JSON.parse(r); } catch (e) { return null; } }).filter(Boolean);
  } catch (e) { return []; }
};

function spoji() {                       // zadnja verzija svakog upita, najnoviji prvi
  const m = new Map();
  for (const u of citaj()) m.set(u.id, u);
  return [...m.values()].reverse();
}

function izmijeni(id, polja) {
  const stari = spoji().find(u => u.id === id);
  if (!stari) return false;
  osiguraj();
  fs.appendFileSync(UPITI, JSON.stringify(Object.assign({}, stari, polja, { id })) + "\n", "utf8");
  return true;
}

// ======================================================== analiza sajta
let kes = null, kesKad = 0;

function analiza() {
  if (kes && Date.now() - kesKad < 60000) return kes;
  const stranice = [];
  for (const jez of ["bs", "en"]) {
    let imena = [];
    try { imena = fs.readdirSync(path.join(KORIJEN, jez)).filter(x => x.endsWith(".html")); } catch (e) { continue; }
    for (const ime of imena.sort()) {
      if (/^google[0-9a-f]+\.html$/.test(ime)) continue;   // Googleov fajl za potvrdu, nije stranica
      const put = path.join(KORIJEN, jez, ime);
      let t = "", st = null;
      try { t = fs.readFileSync(put, "utf8"); st = fs.statSync(put); } catch (e) { continue; }
      const uzmi = (re) => (t.match(re) || [, ""])[1];
      const slike = t.match(/<img\b[^>]*>/gi) || [];
      const veze = [...new Set((t.match(/href="([^"#?:]+?)"/g) || [])
        .map(h => h.slice(6, -1))
        .filter(h => h && !/^(https?:|mailto:|tel:|\/|#)/.test(h)))];
      stranice.push({
        jez, ime, adresa: ime.replace(/\.html$/, ""),
        naslov: uzmi(/<title>([^<]*)<\/title>/),
        opis: uzmi(/name="description" content="([^"]*)"/),
        h1: (t.match(/<h1\b/gi) || []).length,
        h2: (t.match(/<h2\b/gi) || []).length,
        slika: slike.length,
        bezAlt: slike.filter(s => !/\balt=/i.test(s)).length,
        prazanAlt: slike.filter(s => /\balt=""/i.test(s)).length,
        rijeci: t.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, "").replace(/<[^>]+>/g, " ")
          .split(/\s+/).filter(x => x.length > 1).length,
        kb: Math.round(st.size / 1024),
        izmjena: st.mtime.toISOString().slice(0, 10),
        schema: (t.match(/application\/ld\+json/g) || []).length,
        canonical: !!uzmi(/rel="canonical" href="([^"]*)"/),
        hreflang: (t.match(/hreflang="/g) || []).length,
        veze,
      });
    }
  }
  // pokvarene veze
  const postoji = new Set(stranice.map(s => s.jez + "/" + s.adresa));
  for (const s of stranice) {
    s.pokvarene = s.veze.filter(v => {
      const cilj = v.replace(/\.html$/, "").replace(/\/$/, "");
      if (!cilj || cilj.startsWith(".")) return false;
      if (/\.(css|js|png|jpe?g|webp|svg|ico|xml|txt|pdf)$/i.test(v)) return false;
      return !postoji.has(s.jez + "/" + cilj);
    });
  }
  kes = stranice; kesKad = Date.now();
  return stranice;
}

// ======================================================== sesija
const potpisi = d => d + "." + crypto.createHmac("sha256", TAJNA).update(String(d)).digest("hex");

function vazi(k) {
  if (!k) return false;
  const [kad, p] = String(k).split(".");
  if (!kad || !p || Number(kad) < Date.now()) return false;
  const a = Buffer.from(p), b = Buffer.from(crypto.createHmac("sha256", TAJNA).update(kad).digest("hex"));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const prijavljen = req => vazi((String(req.headers.cookie || "").split(";")
  .map(x => x.trim()).find(x => x.startsWith("am_admin=")) || "").slice("am_admin=".length));

const pokusaji = new Map();
const previse = ip => ((pokusaji.get(ip) || []).filter(t => Date.now() - t < 9e5)).length >= 8;
const zabiljezi = ip => pokusaji.set(ip, (pokusaji.get(ip) || []).filter(t => Date.now() - t < 9e5).concat(Date.now()));

// ======================================================== pomoćno
const e = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const dv = n => String(n).padStart(2, "0");
const datum = s => { try { const d = new Date(s); return dv(d.getDate()) + "." + dv(d.getMonth() + 1) + "." + d.getFullYear() + "."; } catch (x) { return s; } };
const vrijeme = s => { try { const d = new Date(s); return datum(s) + " " + dv(d.getHours()) + ":" + dv(d.getMinutes()); } catch (x) { return s; } };

// sparkline iz niza brojeva
function iskra(niz, boja) {
  if (!niz.length) return "";
  const max = Math.max(...niz, 1), w = 104, h = 30;
  const t = niz.map((v, i) => [i * (w / Math.max(niz.length - 1, 1)), h - (v / max) * (h - 4) - 2]);
  const d = t.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">
<path d="${d} L${w} ${h} L0 ${h} Z" fill="${boja}" opacity=".12"></path>
<path d="${d}" fill="none" stroke="${boja}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path></svg>`;
}

const STIL = `
:root{--z:#0b3d2c;--z2:#0f5a3f;--a:#22c55e;--l:#b8f26b;--t:#37493f;--m:#6b7d73;
--c:#d6e8dd;--p:#eef7f1;--b:#e3f0e8;--r:18px;--s:0 1px 2px rgba(11,61,44,.05),0 8px 24px -12px rgba(11,61,44,.14)}
*{box-sizing:border-box}
body{margin:0;font:15px/1.6 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--t);background:var(--b)}
a{color:var(--z2);text-decoration:none}
.ljuska{display:grid;grid-template-columns:250px 1fr;min-height:100vh}

/* ---- bočni meni ---- */
.bok{background:#fff;border-right:1px solid var(--c);padding:18px 14px;display:flex;flex-direction:column;gap:3px;position:sticky;top:0;height:100vh;overflow:auto}
.znak{display:flex;align-items:center;gap:10px;padding:6px 10px 16px}
.znak i{width:36px;height:36px;border-radius:11px;background:var(--z);color:var(--l);display:grid;place-items:center;font-style:normal;font-weight:700}
.znak b{display:block;color:var(--z);font-size:15px;line-height:1.2}
.znak span{display:block;color:var(--m);font-size:11.5px}
.grupa{font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--m);padding:16px 10px 6px}
.bok a.st{display:flex;align-items:center;gap:10px;padding:9px 11px;border-radius:11px;color:var(--t);font-size:14.5px}
.bok a.st:hover{background:var(--p)}
.bok a.st.on{background:var(--z);color:#fff;font-weight:500}
.bok a.st .br{margin-left:auto;background:var(--l);color:var(--z);font-size:11px;border-radius:99px;padding:1px 7px;font-weight:600}
.bok a.st.on .br{background:rgba(255,255,255,.2);color:#fff}
.korisnik{margin-top:auto;display:flex;align-items:center;gap:10px;border:1px solid var(--c);border-radius:14px;padding:10px 12px}
.korisnik i{width:32px;height:32px;border-radius:50%;background:var(--p);color:var(--z);display:grid;place-items:center;font-style:normal;font-weight:700;font-size:13px}
.korisnik b{font-size:13.5px;color:var(--z);display:block;line-height:1.2}
.korisnik span{font-size:11.5px;color:var(--m)}
.korisnik form{margin-left:auto}
.izlaz{background:none;border:0;color:var(--m);cursor:pointer;font-size:17px;padding:4px}
.izlaz:hover{color:var(--z)}

/* ---- sadržaj ---- */
.sadrzaj{padding:26px 30px 70px;max-width:1500px}
.vrh{display:flex;align-items:flex-start;gap:20px;flex-wrap:wrap;margin-bottom:26px}
.vrh h1{font-size:27px;color:var(--z);margin:0 0 3px;letter-spacing:-.02em}
.vrh p{margin:0;color:var(--m)}
.vrh .desno{margin-left:auto;display:flex;gap:8px;align-items:center;flex-wrap:wrap}

.kutije{display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:16px;margin-bottom:24px}
.kutija{background:#fff;border:1px solid var(--c);border-radius:var(--r);padding:18px 20px;box-shadow:var(--s)}
.kutija .gl{display:flex;align-items:center;gap:8px;color:var(--m);font-size:13px;margin-bottom:10px}
.kutija .gl i{width:26px;height:26px;border-radius:8px;background:var(--p);display:grid;place-items:center;font-style:normal;font-size:13px}
.kutija .dno{display:flex;align-items:flex-end;justify-content:space-between;gap:10px}
.kutija b{font-size:31px;color:var(--z);line-height:1;letter-spacing:-.02em;font-weight:700}
.kutija small{display:block;color:var(--m);font-size:12.5px;margin-top:6px}

.ploca{background:#fff;border:1px solid var(--c);border-radius:var(--r);box-shadow:var(--s);margin-bottom:22px;overflow:hidden}
.ploca>h2{font-size:16px;color:var(--z);margin:0;padding:17px 20px;border-bottom:1px solid var(--c);display:flex;align-items:center;gap:10px}
.ploca>h2 span{margin-left:auto;font-weight:400;font-size:13px;color:var(--m)}
.ploca .unutra{padding:18px 20px}

table{width:100%;border-collapse:collapse}
th,td{text-align:left;padding:12px 20px;border-bottom:1px solid var(--c);vertical-align:top;font-size:14px}
th{background:var(--p);color:var(--z);font-size:11px;letter-spacing:.06em;text-transform:uppercase;font-weight:600;position:sticky;top:0}
tbody tr:last-child td{border-bottom:0}
tbody tr:hover{background:#fafdfb}
.num{text-align:right;font-variant-numeric:tabular-nums}

.z{display:inline-block;font-size:11.5px;padding:3px 9px;border-radius:99px;background:var(--p);color:var(--z2);white-space:nowrap}
.z.ok{background:#e7f8ed;color:#11633a}
.z.pazi{background:#fff4d6;color:#8a6200}
.z.lose{background:#fdeceb;color:#8a1f1a}
.z.novo{background:var(--l);color:var(--z);font-weight:600}
.tanko{color:var(--m);font-size:12.5px}
.sivo{color:var(--m)}

select,textarea,input{font:inherit;font-size:14px;border:1px solid var(--c);border-radius:10px;padding:8px 10px;background:#fff;color:var(--t);max-width:100%}
input:focus,select:focus,textarea:focus{outline:2px solid var(--a);outline-offset:1px}
.dug{background:var(--z);color:#fff;border:0;border-radius:10px;padding:9px 16px;font:inherit;font-size:14px;cursor:pointer}
.dug:hover{background:var(--z2)}
.dug.tih{background:#fff;color:var(--z);border:1px solid var(--c)}
.dug.tih:hover{background:var(--p)}
.red{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.prazno{padding:44px;text-align:center;color:var(--m)}
.traka{height:7px;border-radius:99px;background:var(--p);overflow:hidden}
.traka i{display:block;height:100%;background:var(--a)}
.napomena{background:#fffbe9;border:1px solid #f0e3b0;border-radius:12px;padding:12px 15px;margin-bottom:20px;font-size:14px}

.prijava{max-width:380px;margin:13vh auto;background:#fff;border:1px solid var(--c);border-radius:var(--r);padding:32px;box-shadow:var(--s)}
.prijava h1{margin:0 0 18px;font-size:22px;color:var(--z)}
.prijava input{width:100%;margin-bottom:12px}
.prijava .dug{width:100%}
.greska{background:#fdeceb;border:1px solid #f5c2c0;color:#8a1f1a;border-radius:10px;padding:10px 13px;margin-bottom:14px;font-size:14px}

@media(max-width:980px){
  .ljuska{grid-template-columns:1fr}
  .bok{position:static;height:auto;flex-direction:row;flex-wrap:wrap;align-items:center;border-right:0;border-bottom:1px solid var(--c)}
  .grupa,.korisnik span,.znak span{display:none}
  .korisnik{margin:0 0 0 auto}
  .sadrzaj{padding:18px 16px 60px}
  th,td{padding:10px 12px}
}`;

// ======================================================== ljuska
const MENI = [
  ["Pregled", [["/admin", "▦", "Pregled"], ["/admin/upiti", "✉", "Upiti"], ["/admin/izvlacenje", "★", "Izvlačenje"]]],
  ["Sajt", [["/admin/seo", "◎", "SEO"], ["/admin/stranice", "▤", "Stranice"], ["/admin/linkovi", "⛓", "Linkovi"], ["/admin/slike", "▣", "Slike"]]],
  ["Sistem", [["/admin/postavke", "⚙", "Postavke"]]],
];

function ljuska(naslov, uvod, tijelo, gdje, desno) {
  const neobradjeni = spoji().filter(x => x.stanje === "novo").length;
  const meni = MENI.map(([g, s]) => `<div class="grupa">${g}</div>` + s.map(([u, ik, n]) =>
    `<a class="st${u === gdje ? " on" : ""}" href="${u}"><span>${ik}</span>${n}${
      u === "/admin/upiti" && neobradjeni ? `<span class="br">${neobradjeni}</span>` : ""}</a>`).join("")).join("");
  return `<!DOCTYPE html><html lang="bs"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${e(naslov)} — Avdić Media</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${STIL}</style></head><body>
<div class="ljuska">
<aside class="bok">
  <div class="znak"><i>A</i><div><b>Avdić Media</b><span>Admin panel</span></div></div>
  ${meni}
  <a class="st" href="https://avdicmedia.ba" target="_blank" rel="noopener" style="margin-top:14px"><span>↗</span>Otvori sajt</a>
  <div class="korisnik"><i>AA</i><div><b>Ademir</b><span>Administrator</span></div>
    <form method="post" action="/admin/odjava"><button class="izlaz" type="submit" title="Odjava" aria-label="Odjava">⏻</button></form></div>
</aside>
<main class="sadrzaj">
  <div class="vrh"><div><h1>${e(naslov)}</h1><p>${uvod}</p></div>${desno ? `<div class="desno">${desno}</div>` : ""}</div>
  ${tijelo}
</main></div></body></html>`;
}

const stranicaPrijave = g => `<!DOCTYPE html><html lang="bs"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>Prijava — Avdić Media</title><style>${STIL}</style></head><body>
<div class="prijava"><h1>Admin panel</h1>${g ? `<div class="greska">${e(g)}</div>` : ""}
<form method="post" action="/admin/prijava">
<input type="password" name="lozinka" placeholder="Lozinka" aria-label="Lozinka" autocomplete="current-password" required autofocus>
<button class="dug" type="submit">Uđi</button></form></div></body></html>`;

// ======================================================== ekrani
function kutija(ikona, naslov, broj, pod, iskraHtml) {
  return `<div class="kutija"><div class="gl"><i>${ikona}</i>${naslov}</div>
<div class="dno"><div><b>${broj}</b>${pod ? `<small>${pod}</small>` : ""}</div>${iskraHtml || ""}</div></div>`;
}

function pregled() {
  const u = spoji();
  const danas = new Date().toISOString().slice(0, 10);
  const mj = danas.slice(0, 7);
  // zadnjih 14 dana za iskru
  const dani = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
    dani.push(u.filter(x => (x.kad || "").slice(0, 10) === d).length);
  }
  const s = analiza();
  const loseSeo = s.filter(x => !x.opis || x.naslov.length > 60 || x.opis.length > 160 || x.h1 !== 1).length;
  const pokvarenih = s.reduce((n, x) => n + x.pokvarene.length, 0);
  const bezAlt = s.reduce((n, x) => n + x.bezAlt, 0);

  const red = x => `<tr><td><strong>${e(x.ime)}</strong>${x.besplatna ? ' <span class="z novo">prijava</span>' : ""}
<div class="tanko">${e(x.firma || "—")} · <a href="mailto:${e(x.email)}">${e(x.email)}</a></div></td>
<td>${e(x.usluga || "—")}</td>
<td><span class="z${x.stanje === "novo" ? " novo" : ""}">${e(x.stanje)}</span></td>
<td class="tanko">${e(vrijeme(x.kad))}</td></tr>`;

  return ljuska("Pregled", "Šta se dešava na avdicmedia.ba i avdicmedia.com.", `
<div class="kutije">
${kutija("✉", "Upiti ukupno", u.length, u.filter(x => (x.kad || "").slice(0, 7) === mj).length + " ovaj mjesec", iskra(dani, "#22c55e"))}
${kutija("●", "Neobrađeni", u.filter(x => x.stanje === "novo").length, "čekaju odgovor")}
${kutija("★", "Prijave za besplatnu", u.filter(x => x.besplatna).length, u.filter(x => x.besplatna && !x.dobitnik).length + " u igri")}
${kutija("▤", "Stranica na sajtu", s.length, s.filter(x => x.jez === "bs").length + " bs · " + s.filter(x => x.jez === "en").length + " en")}
${kutija("◎", "SEO upozorenja", loseSeo, "stranica traži pažnju")}
${kutija("⛓", "Pokvarenih linkova", pokvarenih, bezAlt + " slika bez opisa")}
</div>
<div class="ploca"><h2>Zadnji upiti <span>${u.length ? "najnovijih " + Math.min(8, u.length) : ""}</span></h2>
${u.length ? `<table><thead><tr><th>Ko</th><th>Zanima ga</th><th>Stanje</th><th>Kad</th></tr></thead>
<tbody>${u.slice(0, 8).map(red).join("")}</tbody></table>`
  : '<div class="prazno">Još nema nijednog upita. Kad neko pošalje formu, pojaviće se ovdje.</div>'}</div>`, "/admin");
}

function upiti(f) {
  let u = spoji();
  if (f === "nova") u = u.filter(x => x.stanje === "novo");
  else if (f === "prijave") u = u.filter(x => x.besplatna);
  else if (f === "rad") u = u.filter(x => x.stanje === "u radu" || x.stanje === "javili smo se");
  const op = s => STANJA.map(x => `<option${x === s ? " selected" : ""}>${x}</option>`).join("");
  const red = x => `<tr>
<td><strong>${e(x.ime)}</strong>${x.besplatna ? ' <span class="z novo">prijava</span>' : ""}
  <div class="tanko">${e(x.firma || "")}</div>
  <div class="tanko"><a href="mailto:${e(x.email)}">${e(x.email)}</a><br><a href="tel:${e(x.telefon)}">${e(x.telefon)}</a></div></td>
<td>${e(x.usluga || "—")}<div class="tanko">${e(x.sajt || "")}</div>
  ${x.stranica ? `<div class="tanko">sa: ${e(x.stranica)}</div>` : ""}</td>
<td style="max-width:360px">${e(x.poruka || "") || '<span class="sivo">(bez poruke)</span>'}</td>
<td class="tanko" style="white-space:nowrap">${e(vrijeme(x.kad))}</td>
<td><form method="post" action="/admin/upiti" class="red">
<input type="hidden" name="id" value="${e(x.id)}">
<select name="stanje">${op(x.stanje)}</select>
<input type="text" name="biljeska" value="${e(x.biljeska || "")}" placeholder="bilješka" style="width:140px">
<button class="dug" type="submit">Sačuvaj</button></form></td></tr>`;
  const v = (k, n) => `<a class="dug ${f === k ? "" : "tih"}" href="/admin/upiti${k ? "?f=" + k : ""}">${n}</a>`;
  return ljuska("Upiti", "Sve što stigne kroz forme na oba sajta. Mail ide kao i prije.",
    `<div class="ploca">${u.length ? `<table><thead><tr><th>Ko</th><th>Šta traži</th><th>Poruka</th><th>Kad</th><th>Obrada</th></tr></thead>
<tbody>${u.map(red).join("")}</tbody></table>` : '<div class="prazno">Nema upita u ovom filteru.</div>'}</div>`,
    "/admin/upiti",
    v("", "Svi") + v("nova", "Neobrađeni") + v("rad", "U radu") + v("prijave", "Prijave"));
}

function izvlacenje(poruka) {
  const p = spoji().filter(x => x.besplatna);
  const igra = p.filter(x => !x.dobitnik);
  const red = x => `<tr><td><strong>${e(x.ime)}</strong><div class="tanko">${e(x.firma || "")}</div></td>
<td class="tanko"><a href="mailto:${e(x.email)}">${e(x.email)}</a><br>${e(x.telefon)}</td>
<td class="tanko">${e(vrijeme(x.kad))}</td>
<td>${x.dobitnik ? `<span class="z ok">dobitnik ${e(datum(x.dobitnik))}</span>` : '<span class="z">u igri</span>'}</td></tr>`;
  return ljuska("Izvlačenje", "Prijave za besplatnu web stranicu. Izvlačenje je 15. u mjesecu, do 1.12.2027.", `
${poruka ? `<div class="napomena">${e(poruka)}</div>` : ""}
<div class="kutije">
${kutija("★", "Prijava ukupno", p.length, "")}
${kutija("◷", "U igri", igra.length, "nisu još dobili")}
${kutija("✓", "Dobitnika", p.length - igra.length, "dosad izvučeno")}
</div>
${igra.length ? `<form method="post" action="/admin/izvlacenje" style="margin-bottom:20px">
<button class="dug" type="submit">Izvuci dobitnika između ${igra.length} prijava</button></form>` : ""}
<div class="ploca">${p.length ? `<table><thead><tr><th>Ko</th><th>Kontakt</th><th>Prijavljen</th><th>Ishod</th></tr></thead>
<tbody>${p.map(red).join("")}</tbody></table>` : '<div class="prazno">Još nema prijava.</div>'}</div>`, "/admin/izvlacenje");
}

function seo() {
  const s = analiza();
  const duple = {};
  for (const x of s) {
    const k = x.jez + "|" + x.naslov;
    (duple[k] = duple[k] || []).push(x);
  }
  const dupli = Object.values(duple).filter(g => g.length > 1);
  const problem = x => {
    const p = [];
    if (!x.naslov) p.push(["lose", "nema naslova"]);
    else if (x.naslov.length > 60) p.push(["pazi", "naslov " + x.naslov.length]);
    if (!x.opis) p.push(["lose", "nema opisa"]);
    else if (x.opis.length > 160) p.push(["pazi", "opis " + x.opis.length]);
    else if (x.opis.length < 70) p.push(["pazi", "opis kratak " + x.opis.length]);
    if (x.h1 === 0) p.push(["lose", "nema h1"]);
    if (x.h1 > 1) p.push(["pazi", x.h1 + " h1"]);
    if (!x.canonical) p.push(["pazi", "nema canonical"]);
    if (!x.hreflang) p.push(["pazi", "nema hreflang"]);
    if (!x.schema) p.push(["pazi", "nema schema"]);
    if (x.rijeci < 250) p.push(["pazi", "malo teksta"]);
    return p;
  };
  const sa = s.map(x => ({ x, p: problem(x) })).filter(o => o.p.length)
    .sort((a, b) => b.p.length - a.p.length);
  const red = o => `<tr>
<td class="tanko">${o.x.jez}</td>
<td><a href="${DOMENA[o.x.jez]}${e(o.x.adresa)}" target="_blank" rel="noopener">${e(o.x.adresa)}</a>
  <div class="tanko">${e(o.x.naslov).slice(0, 70)}</div></td>
<td>${o.p.map(([k, t]) => `<span class="z ${k}">${e(t)}</span>`).join(" ")}</td>
<td class="num tanko">${o.x.rijeci}</td></tr>`;
  return ljuska("SEO", "Šta Google vidi na svakoj stranici i gdje su rupe.", `
<div class="kutije">
${kutija("▤", "Stranica provjereno", s.length, "bs i en zajedno")}
${kutija("✓", "Bez zamjerke", s.length - sa.length, "ništa za popraviti")}
${kutija("!", "Traže pažnju", sa.length, "jedna ili više zamjerki")}
${kutija("⧉", "Duplih naslova", dupli.length, "grupa s istim naslovom")}
${kutija("∑", "Prosječno riječi", Math.round(s.reduce((n, x) => n + x.rijeci, 0) / Math.max(s.length, 1)), "po stranici")}
${kutija("◈", "Sa schema oznakom", s.filter(x => x.schema).length, "od " + s.length)}
</div>
${dupli.length ? `<div class="ploca"><h2>Isti naslov na više stranica</h2>
<table><tbody>${dupli.map(g => `<tr><td>${e(g[0].naslov)}</td><td class="tanko">${
  g.map(x => x.jez + "/" + x.adresa).join("<br>")}</td></tr>`).join("")}</tbody></table></div>` : ""}
<div class="ploca"><h2>Stranice koje traže pažnju <span>${sa.length}</span></h2>
${sa.length ? `<table><thead><tr><th>Jezik</th><th>Stranica</th><th>Šta fali</th><th class="num">Riječi</th></tr></thead>
<tbody>${sa.map(red).join("")}</tbody></table>` : '<div class="prazno">Sve stranice su uredne.</div>'}</div>`, "/admin/seo");
}

function stranice(sort) {
  let s = analiza().slice();
  if (sort === "kb") s.sort((a, b) => b.kb - a.kb);
  else if (sort === "rijeci") s.sort((a, b) => a.rijeci - b.rijeci);
  else if (sort === "izmjena") s.sort((a, b) => (a.izmjena < b.izmjena ? 1 : -1));
  const maxKb = Math.max(...s.map(x => x.kb), 1);
  const red = x => `<tr>
<td class="tanko">${x.jez}</td>
<td><a href="${DOMENA[x.jez]}${e(x.adresa)}" target="_blank" rel="noopener">${e(x.adresa)}</a></td>
<td>${e(x.naslov).slice(0, 62)}<div class="tanko${x.naslov.length > 60 ? ' style="color:#8a1f1a"' : ""}">${x.naslov.length} znakova</div></td>
<td class="num">${x.rijeci}</td>
<td class="num">${x.h1}</td>
<td class="num">${x.slika}${x.bezAlt ? ` <span class="z lose">${x.bezAlt} bez alt</span>` : ""}</td>
<td style="min-width:110px">${x.kb} KB<div class="traka"><i style="width:${Math.round(x.kb / maxKb * 100)}%"></i></div></td>
<td class="tanko">${e(x.izmjena)}</td></tr>`;
  const v = (k, n) => `<a class="dug ${sort === k ? "" : "tih"}" href="/admin/stranice${k ? "?s=" + k : ""}">${n}</a>`;
  return ljuska("Stranice", "Sve stranice sajta, s težinom, brojem riječi i slikama.",
    `<div class="ploca"><table><thead><tr><th>Jez</th><th>Adresa</th><th>Naslov</th>
<th class="num">Riječi</th><th class="num">H1</th><th class="num">Slike</th><th>Težina</th><th>Izmjena</th></tr></thead>
<tbody>${s.map(red).join("")}</tbody></table></div>`, "/admin/stranice",
    v("", "Po imenu") + v("kb", "Najteže") + v("rijeci", "Najmanje teksta") + v("izmjena", "Najnovije"));
}

function linkovi() {
  const s = analiza();
  const lose = s.filter(x => x.pokvarene.length);
  const ukupno = s.reduce((n, x) => n + x.veze.length, 0);
  const broj = lose.reduce((n, x) => n + x.pokvarene.length, 0);
  // koje mete najčešće fale
  const mete = {};
  for (const x of lose) for (const v of x.pokvarene) mete[v] = (mete[v] || 0) + 1;
  const popis = Object.entries(mete).sort((a, b) => b[1] - a[1]);
  return ljuska("Linkovi", "Provjera svih internih veza na sajtu.", `
<div class="kutije">
${kutija("⛓", "Internih veza", ukupno, "na svim stranicama")}
${kutija("✓", "Ispravnih", ukupno - broj, "vode negdje")}
${kutija("✕", "Pokvarenih", broj, lose.length + " stranica pogođeno")}
</div>
${broj ? `<div class="ploca"><h2>Mete koje ne postoje</h2>
<table><thead><tr><th>Veza vodi na</th><th class="num">Koliko puta</th></tr></thead>
<tbody>${popis.map(([m, n]) => `<tr><td><code>${e(m)}</code></td><td class="num">${n}</td></tr>`).join("")}</tbody></table></div>
<div class="ploca"><h2>Gdje se nalaze</h2>
<table><thead><tr><th>Stranica</th><th>Pokvarene veze</th></tr></thead>
<tbody>${lose.map(x => `<tr><td class="tanko">${x.jez}/${e(x.adresa)}</td>
<td>${x.pokvarene.map(v => `<code>${e(v)}</code>`).join(", ")}</td></tr>`).join("")}</tbody></table></div>`
  : '<div class="ploca"><div class="prazno">Nijedna interna veza ne vodi u prazno. Čisto.</div></div>'}`, "/admin/linkovi");
}

function slike() {
  const s = analiza();
  const bez = s.filter(x => x.bezAlt).sort((a, b) => b.bezAlt - a.bezAlt);
  const uk = s.reduce((n, x) => n + x.slika, 0);
  const ukBez = s.reduce((n, x) => n + x.bezAlt, 0);
  const ukPrazan = s.reduce((n, x) => n + x.prazanAlt, 0);
  return ljuska("Slike", "Opisi slika (alt) važni su i za Google i za čitače ekrana.", `
<div class="kutije">
${kutija("▣", "Slika ukupno", uk, "na svim stranicama")}
${kutija("✓", "S opisom", uk - ukBez, "")}
${kutija("✕", "Bez alt oznake", ukBez, bez.length + " stranica")}
${kutija("—", "Prazan alt", ukPrazan, "ukrasne slike, to je uredu")}
</div>
<div class="ploca"><h2>Stranice sa slikama bez opisa</h2>
${bez.length ? `<table><thead><tr><th>Jez</th><th>Stranica</th><th class="num">Slika</th><th class="num">Bez alt</th></tr></thead>
<tbody>${bez.map(x => `<tr><td class="tanko">${x.jez}</td>
<td><a href="${DOMENA[x.jez]}${e(x.adresa)}" target="_blank" rel="noopener">${e(x.adresa)}</a></td>
<td class="num">${x.slika}</td><td class="num"><span class="z lose">${x.bezAlt}</span></td></tr>`).join("")}</tbody></table>`
  : '<div class="prazno">Sve slike imaju opis.</div>'}</div>`, "/admin/slike");
}

function postavke() {
  const im = k => process.env[k] ? '<span class="z ok">postavljeno</span>' : '<span class="z lose">nedostaje</span>';
  const broj = (j) => { try { return fs.readFileSync(path.join(KORIJEN, j, "sitemap.xml"), "utf8").split("<loc>").length - 1; } catch (e) { return 0; } };
  const s = analiza();
  const u = citaj();
  let vel = 0; try { vel = fs.statSync(UPITI).size; } catch (e) {}
  return ljuska("Postavke", "Stanje sistema. Vrijednosti se mijenjaju u OctaDeployu, ne ovdje.", `
<div class="ploca"><h2>Varijable okoline</h2>
<table><tbody>
<tr><td><code>ADMIN_LOZINKA</code><div class="tanko">lozinka za ovaj panel</div></td><td>${im("ADMIN_LOZINKA")}</td></tr>
<tr><td><code>ADMIN_TAJNA</code><div class="tanko">bez nje te odjavi pri svakom restartu</div></td><td>${im("ADMIN_TAJNA")}</td></tr>
<tr><td><code>RECAPTCHA_SECRET</code><div class="tanko">bez nje forma ne radi</div></td><td>${im("RECAPTCHA_SECRET")}</td></tr>
<tr><td><code>SMTP_USER</code><div class="tanko">nalog s kojeg ide mail</div></td><td>${im("SMTP_USER")}</td></tr>
<tr><td><code>SMTP_PASS</code><div class="tanko">lozinka tog naloga</div></td><td>${im("SMTP_PASS")}</td></tr>
</tbody></table></div>
<div class="ploca"><h2>Sajt</h2>
<table><tbody>
<tr><td>Stranica u <code>public/bs</code></td><td class="num">${s.filter(x => x.jez === "bs").length}</td></tr>
<tr><td>Stranica u <code>public/en</code></td><td class="num">${s.filter(x => x.jez === "en").length}</td></tr>
<tr><td>Adresa u sitemapu (bs)</td><td class="num">${broj("bs")}</td></tr>
<tr><td>Adresa u sitemapu (en)</td><td class="num">${broj("en")}</td></tr>
</tbody></table></div>
<div class="ploca"><h2>Pohrana upita</h2>
<table><tbody>
<tr><td>Fajl</td><td><code>.data/upiti.jsonl</code></td></tr>
<tr><td>Zapisa u fajlu</td><td class="num">${u.length}</td></tr>
<tr><td>Različitih upita</td><td class="num">${spoji().length}</td></tr>
<tr><td>Veličina</td><td class="num">${(vel / 1024).toFixed(1)} KB</td></tr>
</tbody></table>
<div class="unutra tanko">Ako se ovaj broj vrati na nulu poslije objave, znači da se fajl
briše pri redeployu i treba ga prebaciti izvan kontejnera. Mail u međuvremenu ide uvijek.</div></div>`, "/admin/postavke");
}

// ======================================================== rutiranje
const tijelo = req => new Promise(r => {
  let s = ""; req.on("data", c => { s += c; if (s.length > 20000) req.destroy(); });
  req.on("end", () => r(new URLSearchParams(s)));
});

const posalji = (res, st, html) => {
  res.writeHead(st, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
    "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" });
  res.end(html);
};
const vodi = (res, k, kolacic) => {
  const h = { location: k, "cache-control": "no-store" };
  if (kolacic) h["set-cookie"] = kolacic;
  res.writeHead(303, h); res.end();
};

async function ruta(req, res, put) {
  if (!ukljucen()) {
    posalji(res, 503, stranicaPrijave("Panel nije uključen. Postavite ADMIN_LOZINKA pa restartujte aplikaciju."));
    return true;
  }
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  const sig = (req.headers["x-forwarded-proto"] || "").includes("https") || req.socket.encrypted;
  const kol = v => "am_admin=" + v + "; Path=/admin; HttpOnly; SameSite=Strict; "
    + (sig ? "Secure; " : "") + (v ? "Max-Age=" + TRAJANJE / 1000 : "Max-Age=0");
  const up = new URL(req.url, "http://x").searchParams;

  if (put === "/admin/prijava") {
    if (req.method === "POST") {
      if (previse(ip)) return posalji(res, 429, stranicaPrijave("Previše pokušaja. Sačekajte petnaest minuta.")), true;
      const f = await tijelo(req);
      const a = Buffer.from(String(f.get("lozinka") || "")), b = Buffer.from(process.env.ADMIN_LOZINKA.trim());
      if (!(a.length === b.length && crypto.timingSafeEqual(a, b))) {
        zabiljezi(ip);
        return posalji(res, 401, stranicaPrijave("Pogrešna lozinka.")), true;
      }
      return vodi(res, "/admin", kol(potpisi(Date.now() + TRAJANJE))), true;
    }
    return posalji(res, 200, stranicaPrijave("")), true;
  }
  if (put === "/admin/odjava") return vodi(res, "/admin/prijava", kol("")), true;
  if (!prijavljen(req)) return vodi(res, "/admin/prijava"), true;

  if (put === "/admin" || put === "/admin/") return posalji(res, 200, pregled()), true;

  if (put === "/admin/upiti") {
    if (req.method === "POST") {
      const f = await tijelo(req);
      izmijeni(String(f.get("id") || ""), {
        stanje: STANJA.includes(f.get("stanje")) ? f.get("stanje") : "novo",
        biljeska: String(f.get("biljeska") || "").slice(0, 500),
      });
      return vodi(res, "/admin/upiti"), true;
    }
    return posalji(res, 200, upiti(up.get("f") || "")), true;
  }

  if (put === "/admin/izvlacenje") {
    if (req.method === "POST") {
      const i = spoji().filter(x => x.besplatna && !x.dobitnik);
      if (!i.length) return posalji(res, 200, izvlacenje("Nema prijava u igri.")), true;
      const d = i[crypto.randomInt(i.length)];
      izmijeni(d.id, { dobitnik: new Date().toISOString().slice(0, 10) });
      return posalji(res, 200, izvlacenje("Izvučen je: " + d.ime + (d.firma ? " (" + d.firma + ")" : "")
        + " — " + d.email + ", " + d.telefon)), true;
    }
    return posalji(res, 200, izvlacenje("")), true;
  }

  if (put === "/admin/seo") return posalji(res, 200, seo()), true;
  if (put === "/admin/stranice") return posalji(res, 200, stranice(up.get("s") || "")), true;
  if (put === "/admin/linkovi") return posalji(res, 200, linkovi()), true;
  if (put === "/admin/slike") return posalji(res, 200, slike()), true;
  if (put === "/admin/postavke") return posalji(res, 200, postavke()), true;

  return vodi(res, "/admin"), true;
}

module.exports = { ruta, sacuvajUpit, ukljucen };
