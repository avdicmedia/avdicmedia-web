// Admin panel za avdicmedia.ba / .com
//
// Prijava ide lozinkom iz ADMIN_LOZINKA. Ako ta varijabla nije postavljena,
// panel se uopće ne uključuje — nema zadane lozinke, namjerno.
// Sesija je potpisan kolačić (HMAC), bez baze i bez vanjskih biblioteka.
//
// Podaci se pišu u .data/upiti.jsonl, jedan upit po redu. Mail i dalje ide
// kao i prije, pa je pošta rezervna kopija ako se fajl izgubi.

const fs = require("fs"), path = require("path"), crypto = require("crypto");

const DATA = path.join(__dirname, ".data");
const UPITI = path.join(DATA, "upiti.jsonl");
const STANJA = ["novo", "javili smo se", "u radu", "dobiveno", "odbijeno"];
const TRAJANJE = 12 * 60 * 60 * 1000;   // sesija vrijedi 12 sati

const ukljucen = () => !!(process.env.ADMIN_LOZINKA || "").trim();

// tajna za potpis: iz okoline ako postoji, inače nasumična pri pokretanju
// (tada se svi odjave pri restartu, što je prihvatljivo)
const TAJNA = (process.env.ADMIN_TAJNA || "").trim() || crypto.randomBytes(32).toString("hex");

// ---------------------------------------------------------------- pohrana
function osiguraj() {
  try { fs.mkdirSync(DATA, { recursive: true }); } catch (e) { /* postoji */ }
}

function sacuvajUpit(u) {
  try {
    osiguraj();
    const red = Object.assign({
      id: crypto.randomUUID(), kad: new Date().toISOString(), stanje: "novo", biljeska: "",
    }, u);
    fs.appendFileSync(UPITI, JSON.stringify(red) + "\n", "utf8");
    return red.id;
  } catch (e) {
    console.error("Upit nije zapisan:", e && e.message);   // mail je svejedno otišao
    return null;
  }
}

function svi() {
  try {
    return fs.readFileSync(UPITI, "utf8").split("\n").filter(Boolean)
      .map(r => { try { return JSON.parse(r); } catch (e) { return null; } })
      .filter(Boolean).reverse();          // najnoviji gore
  } catch (e) { return []; }
}

// izmjene se dopisuju kao novi red s istim id-om; vrijedi zadnji
function izmijeni(id, polja) {
  const stari = svi().find(u => u.id === id);
  if (!stari) return false;
  osiguraj();
  fs.appendFileSync(UPITI, JSON.stringify(Object.assign({}, stari, polja, { id })) + "\n", "utf8");
  return true;
}

function spoji(lista) {           // zadrži samo zadnju verziju svakog upita
  const m = new Map();
  for (const u of lista.slice().reverse()) m.set(u.id, u);
  return [...m.values()].reverse();
}

// ---------------------------------------------------------------- sesija
function potpisi(do_kada) {
  const h = crypto.createHmac("sha256", TAJNA).update(String(do_kada)).digest("hex");
  return do_kada + "." + h;
}

function vazi(kolacic) {
  if (!kolacic) return false;
  const [kad, potpis] = String(kolacic).split(".");
  if (!kad || !potpis) return false;
  if (Number(kad) < Date.now()) return false;
  const tacan = crypto.createHmac("sha256", TAJNA).update(kad).digest("hex");
  const a = Buffer.from(potpis), b = Buffer.from(tacan);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function prijavljen(req) {
  const c = String(req.headers.cookie || "").split(";")
    .map(x => x.trim()).find(x => x.startsWith("am_admin="));
  return vazi(c && c.slice("am_admin=".length));
}

// ogranicenje pokusaja prijave po IP-u
const pokusaji = new Map();
function previse(ip) {
  const sad = Date.now();
  const lista = (pokusaji.get(ip) || []).filter(t => sad - t < 15 * 60 * 1000);
  pokusaji.set(ip, lista);
  return lista.length >= 8;
}
function zabiljezi(ip) {
  const lista = pokusaji.get(ip) || [];
  lista.push(Date.now());
  pokusaji.set(ip, lista);
}

// ---------------------------------------------------------------- prikaz
const e = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const datum = s => {
  try {
    const d = new Date(s);
    const dv = n => String(n).padStart(2, "0");
    return dv(d.getDate()) + "." + dv(d.getMonth() + 1) + "." + d.getFullYear() + ". " + dv(d.getHours()) + ":" + dv(d.getMinutes());
  } catch (x) { return s; }
};

const STIL = `
:root{--z:#0b3d2c;--z2:#0f5a3f;--a:#22c55e;--l:#b8f26b;--t:#3c4f45;--m:#5f6f68;--c:#dfeae3;--p:#eef7f1}
*{box-sizing:border-box}
body{margin:0;font:15px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--t);background:#f7faf8}
a{color:var(--z2)}
header{background:var(--z);color:#fff;padding:0 22px;display:flex;align-items:center;gap:22px;min-height:58px;flex-wrap:wrap}
header b{font-size:16px}
header nav{display:flex;gap:16px;margin-right:auto;flex-wrap:wrap}
header nav a{color:rgba(255,255,255,.78);text-decoration:none;padding:6px 0;border-bottom:2px solid transparent}
header nav a:hover{color:#fff}
header nav a.on{color:var(--l);border-color:var(--l)}
header form{margin:0}
.odjava{background:none;border:1px solid rgba(255,255,255,.3);color:#fff;border-radius:7px;padding:6px 14px;font:inherit;font-size:14px;cursor:pointer}
main{max-width:1180px;margin:0 auto;padding:26px 22px 70px}
h1{font-size:25px;color:var(--z);margin:0 0 4px}
.uvod{color:var(--m);margin:0 0 24px}
.kutije{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:14px;margin-bottom:28px}
.kutija{background:#fff;border:1px solid var(--c);border-radius:13px;padding:17px 19px}
.kutija b{display:block;font-size:29px;color:var(--z);line-height:1.1}
.kutija span{display:block;font-size:13px;color:var(--m);margin-top:5px}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid var(--c);border-radius:13px;overflow:hidden}
th,td{text-align:left;padding:11px 13px;border-bottom:1px solid var(--c);vertical-align:top;font-size:14px}
th{background:var(--p);color:var(--z);font-size:12px;letter-spacing:.05em;text-transform:uppercase}
tr:last-child td{border-bottom:0}
.znak{display:inline-block;font-size:11.5px;padding:3px 9px;border-radius:99px;background:var(--p);color:var(--z2);white-space:nowrap}
.znak.novo{background:var(--l);color:var(--z)}
.tanko{color:var(--m);font-size:13px}
select,textarea,input{font:inherit;font-size:14px;border:1px solid var(--c);border-radius:8px;padding:7px 9px;background:#fff;color:var(--t);max-width:100%}
button.dug{background:var(--z);color:#fff;border:0;border-radius:8px;padding:8px 15px;font:inherit;font-size:14px;cursor:pointer}
button.dug:hover{background:var(--z2)}
.red{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.prazno{background:#fff;border:1px dashed var(--c);border-radius:13px;padding:40px;text-align:center;color:var(--m)}
.prijava{max-width:370px;margin:14vh auto;background:#fff;border:1px solid var(--c);border-radius:15px;padding:30px}
.prijava h1{margin-bottom:18px}
.prijava input{width:100%;margin-bottom:12px}
.prijava button{width:100%}
.greska{background:#fdeceb;border:1px solid #f5c2c0;color:#8a1f1a;border-radius:8px;padding:10px 12px;margin-bottom:14px;font-size:14px}
.napomena{background:#fffbe6;border:1px solid #f2e3a0;border-radius:10px;padding:12px 14px;margin-bottom:22px;font-size:14px}
@media(max-width:720px){main{padding:18px 14px 60px}th:nth-child(4),td:nth-child(4){display:none}}
`;

function stranica(naslov, tijelo, gdje) {
  const veze = [["/admin", "Pregled"], ["/admin/upiti", "Upiti"],
                ["/admin/izvlacenje", "Izvlačenje"], ["/admin/stranice", "Stranice"]];
  const nav = veze.map(([u, n]) =>
    `<a href="${u}"${u === gdje ? ' class="on"' : ""}>${n}</a>`).join("");
  return `<!DOCTYPE html><html lang="bs"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${e(naslov)} · Avdić Media</title><style>${STIL}</style></head><body>
<header><b>Avdić Media</b><nav>${nav}</nav>
<form method="post" action="/admin/odjava"><button class="odjava" type="submit">Odjava</button></form></header>
<main>${tijelo}</main></body></html>`;
}

function stranicaPrijave(greska) {
  return `<!DOCTYPE html><html lang="bs"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Prijava · Avdić Media</title><style>${STIL}</style></head><body>
<div class="prijava"><h1>Prijava</h1>
${greska ? `<div class="greska">${e(greska)}</div>` : ""}
<form method="post" action="/admin/prijava">
<input type="password" name="lozinka" placeholder="Lozinka" aria-label="Lozinka" autocomplete="current-password" required autofocus>
<button class="dug" type="submit">Uđi</button></form></div></body></html>`;
}

// ---------------------------------------------------------------- ekrani
function pregled() {
  const u = spoji(svi());
  const danas = new Date().toISOString().slice(0, 10);
  const mjesec = danas.slice(0, 7);
  const broj = {
    sve: u.length,
    danas: u.filter(x => (x.kad || "").slice(0, 10) === danas).length,
    mjesec: u.filter(x => (x.kad || "").slice(0, 7) === mjesec).length,
    nova: u.filter(x => x.stanje === "novo").length,
    prijave: u.filter(x => x.besplatna).length,
  };
  const zadnji = u.slice(0, 8).map(x => `<tr>
<td>${e(x.ime)}${x.besplatna ? ' <span class="znak novo">prijava</span>' : ""}<div class="tanko">${e(x.firma || "")}</div></td>
<td>${e(x.usluga || "—")}</td><td><span class="znak${x.stanje === "novo" ? " novo" : ""}">${e(x.stanje)}</span></td>
<td class="tanko">${e(datum(x.kad))}</td></tr>`).join("");
  return stranica("Pregled", `<h1>Pregled</h1>
<p class="uvod">Šta se dešava na avdicmedia.ba i avdicmedia.com.</p>
<div class="kutije">
<div class="kutija"><b>${broj.sve}</b><span>upita ukupno</span></div>
<div class="kutija"><b>${broj.nova}</b><span>neobrađenih</span></div>
<div class="kutija"><b>${broj.danas}</b><span>danas</span></div>
<div class="kutija"><b>${broj.mjesec}</b><span>ovaj mjesec</span></div>
<div class="kutija"><b>${broj.prijave}</b><span>prijava za besplatnu stranicu</span></div>
</div>
<h2 style="font-size:18px;color:var(--z)">Zadnji upiti</h2>
${u.length ? `<table><tr><th>Ko</th><th>Zanima ga</th><th>Stanje</th><th>Kad</th></tr>${zadnji}</table>`
           : '<div class="prazno">Još nema nijednog upita.</div>'}`, "/admin");
}

function upiti(filter) {
  let u = spoji(svi());
  if (filter === "nova") u = u.filter(x => x.stanje === "novo");
  if (filter === "prijave") u = u.filter(x => x.besplatna);
  const opcije = s => STANJA.map(x => `<option${x === s ? " selected" : ""}>${x}</option>`).join("");
  const red = x => `<tr>
<td><strong>${e(x.ime)}</strong>${x.besplatna ? ' <span class="znak novo">prijava</span>' : ""}
  <div class="tanko">${e(x.firma || "")}</div>
  <div class="tanko"><a href="mailto:${e(x.email)}">${e(x.email)}</a> · <a href="tel:${e(x.telefon)}">${e(x.telefon)}</a></div></td>
<td>${e(x.usluga || "—")}<div class="tanko">${e(x.sajt || "")}${x.stranica ? " · " + e(x.stranica) : ""}</div></td>
<td style="max-width:320px">${e(x.poruka || "").slice(0, 400) || '<span class="tanko">(bez poruke)</span>'}</td>
<td class="tanko">${e(datum(x.kad))}</td>
<td><form method="post" action="/admin/upiti" class="red">
  <input type="hidden" name="id" value="${e(x.id)}">
  <select name="stanje">${opcije(x.stanje)}</select>
  <input type="text" name="biljeska" value="${e(x.biljeska || "")}" placeholder="bilješka" style="width:130px">
  <button class="dug" type="submit">Sačuvaj</button></form></td></tr>`;
  const v = f => `<a href="/admin/upiti${f ? "?f=" + f : ""}"${filter === f || (!filter && !f) ? ' class="znak novo"' : ' class="znak"'}>`;
  return stranica("Upiti", `<h1>Upiti</h1>
<p class="uvod">Sve što je stiglo kroz forme na oba sajta. Mail i dalje ide kao i prije.</p>
<p class="red" style="margin-bottom:16px">${v("")}svi</a> ${v("nova")}neobrađeni</a> ${v("prijave")}prijave za besplatnu</a></p>
${u.length ? `<table><tr><th>Ko</th><th>Šta traži</th><th>Poruka</th><th>Kad</th><th>Obrada</th></tr>${u.map(red).join("")}</table>`
           : '<div class="prazno">Nema upita u ovom filteru.</div>'}`, "/admin/upiti");
}

function izvlacenje(poruka) {
  const p = spoji(svi()).filter(x => x.besplatna);
  const red = x => `<tr><td><strong>${e(x.ime)}</strong><div class="tanko">${e(x.firma || "")}</div></td>
<td class="tanko"><a href="mailto:${e(x.email)}">${e(x.email)}</a><br>${e(x.telefon)}</td>
<td class="tanko">${e(datum(x.kad))}</td>
<td>${x.dobitnik ? '<span class="znak novo">dobitnik ' + e(x.dobitnik) + "</span>" : '<span class="tanko">—</span>'}</td></tr>`;
  const uigri = p.filter(x => !x.dobitnik);
  return stranica("Izvlačenje", `<h1>Izvlačenje</h1>
<p class="uvod">Prijave za besplatnu web stranicu. Izvlačenje je 15. u mjesecu, akcija traje do 1.12.2027.</p>
${poruka ? `<div class="napomena">${e(poruka)}</div>` : ""}
<div class="kutije">
<div class="kutija"><b>${p.length}</b><span>prijava ukupno</span></div>
<div class="kutija"><b>${uigri.length}</b><span>u igri</span></div>
<div class="kutija"><b>${p.length - uigri.length}</b><span>dosadašnjih dobitnika</span></div>
</div>
${uigri.length ? `<form method="post" action="/admin/izvlacenje" style="margin-bottom:20px">
<button class="dug" type="submit">Izvuci dobitnika između ${uigri.length} prijava</button></form>` : ""}
${p.length ? `<table><tr><th>Ko</th><th>Kontakt</th><th>Prijavljen</th><th>Ishod</th></tr>${p.map(red).join("")}</table>`
           : '<div class="prazno">Još nema prijava.</div>'}`, "/admin/izvlacenje");
}

function stranice() {
  const root = path.join(__dirname, "public");
  const red = [];
  for (const jez of ["bs", "en"]) {
    let f = [];
    try { f = fs.readdirSync(path.join(root, jez)).filter(x => x.endsWith(".html")); } catch (x) { /* nema */ }
    for (const ime of f.sort()) {
      let naslov = "", opis = "";
      try {
        const s = fs.readFileSync(path.join(root, jez, ime), "utf8").slice(0, 4000);
        naslov = (s.match(/<title>([^<]*)<\/title>/) || [, ""])[1];
        opis = (s.match(/name="description" content="([^"]*)"/) || [, ""])[1];
      } catch (x) { /* preskoči */ }
      red.push({ jez, ime, naslov, opis });
    }
  }
  const dug = red.filter(x => x.naslov.length > 60 || x.opis.length > 160 || !x.opis).length;
  const dom = j => j === "bs" ? "https://avdicmedia.ba/" : "https://avdicmedia.com/";
  return stranica("Stranice", `<h1>Stranice</h1>
<p class="uvod">Naslovi i opisi svih stranica, onako kako ih Google vidi.</p>
<div class="kutije">
<div class="kutija"><b>${red.length}</b><span>stranica ukupno</span></div>
<div class="kutija"><b>${red.filter(x => x.jez === "bs").length}</b><span>bosanskih</span></div>
<div class="kutija"><b>${red.filter(x => x.jez === "en").length}</b><span>engleskih</span></div>
<div class="kutija"><b>${dug}</b><span>traže pažnju</span></div>
</div>
<p class="uvod" style="font-size:13.5px">Naslov iznad 60 znakova i opis iznad 160 Google skraćuje. Stranica bez opisa je označena crveno.</p>
<table><tr><th>Stranica</th><th>Naslov</th><th>Opis</th></tr>
${red.map(x => `<tr>
<td class="tanko">${e(x.jez)} · <a href="${dom(x.jez)}${e(x.ime.replace(/\.html$/, ""))}" target="_blank" rel="noopener">${e(x.ime.replace(/\.html$/, ""))}</a></td>
<td>${e(x.naslov)}<div class="tanko"${x.naslov.length > 60 ? ' style="color:#b4342c"' : ""}>${x.naslov.length} znakova</div></td>
<td class="tanko">${e(x.opis).slice(0, 150) || '<span style="color:#b4342c">nema opisa</span>'}
<div${x.opis.length > 160 ? ' style="color:#b4342c"' : ""}>${x.opis.length} znakova</div></td></tr>`).join("")}
</table>`, "/admin/stranice");
}

// ---------------------------------------------------------------- rutiranje
function tijelo(req) {
  return new Promise(r => {
    let s = "";
    req.on("data", c => { s += c; if (s.length > 20000) req.destroy(); });
    req.on("end", () => r(new URLSearchParams(s)));
  });
}

const posalji = (res, status, html) => {
  res.writeHead(status, {
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
    "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer",
  });
  res.end(html);
};
const vodi = (res, kuda) => { res.writeHead(303, { location: kuda, "cache-control": "no-store" }); res.end(); };

async function ruta(req, res, put) {
  if (!ukljucen()) {
    posalji(res, 503, stranicaPrijave("Panel nije uključen. Postavite varijablu ADMIN_LOZINKA pa restartujte aplikaciju."));
    return true;
  }
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  const sigurno = (req.headers["x-forwarded-proto"] || "").includes("https") || req.socket.encrypted;
  const kolacic = v => "am_admin=" + v + "; Path=/admin; HttpOnly; SameSite=Strict; "
    + (sigurno ? "Secure; " : "") + (v ? "Max-Age=" + TRAJANJE / 1000 : "Max-Age=0");

  if (put === "/admin/prijava") {
    if (req.method === "POST") {
      if (previse(ip)) { posalji(res, 429, stranicaPrijave("Previše pokušaja. Sačekajte petnaest minuta.")); return true; }
      const f = await tijelo(req);
      const data = Buffer.from(String(f.get("lozinka") || ""));
      const tacna = Buffer.from(process.env.ADMIN_LOZINKA.trim());
      const ok = data.length === tacna.length && crypto.timingSafeEqual(data, tacna);
      if (!ok) { zabiljezi(ip); posalji(res, 401, stranicaPrijave("Pogrešna lozinka.")); return true; }
      res.writeHead(303, { location: "/admin", "set-cookie": kolacic(potpisi(Date.now() + TRAJANJE)), "cache-control": "no-store" });
      res.end(); return true;
    }
    posalji(res, 200, prijavljen(req) ? stranicaPrijave("") : stranicaPrijave(""));
    return true;
  }

  if (put === "/admin/odjava") {
    res.writeHead(303, { location: "/admin/prijava", "set-cookie": kolacic(""), "cache-control": "no-store" });
    res.end(); return true;
  }

  if (!prijavljen(req)) { vodi(res, "/admin/prijava"); return true; }

  if (put === "/admin" || put === "/admin/") { posalji(res, 200, pregled()); return true; }

  if (put === "/admin/upiti") {
    if (req.method === "POST") {
      const f = await tijelo(req);
      izmijeni(String(f.get("id") || ""), {
        stanje: STANJA.includes(f.get("stanje")) ? f.get("stanje") : "novo",
        biljeska: String(f.get("biljeska") || "").slice(0, 500),
      });
      vodi(res, "/admin/upiti"); return true;
    }
    const f = new URL(req.url, "http://x").searchParams.get("f") || "";
    posalji(res, 200, upiti(f)); return true;
  }

  if (put === "/admin/izvlacenje") {
    if (req.method === "POST") {
      const u = spoji(svi()).filter(x => x.besplatna && !x.dobitnik);
      if (!u.length) { posalji(res, 200, izvlacenje("Nema prijava u igri.")); return true; }
      const izabran = u[crypto.randomInt(u.length)];
      izmijeni(izabran.id, { dobitnik: new Date().toISOString().slice(0, 10) });
      posalji(res, 200, izvlacenje("Izvučen je: " + izabran.ime + (izabran.firma ? " (" + izabran.firma + ")" : "")
        + " — " + izabran.email + ", " + izabran.telefon));
      return true;
    }
    posalji(res, 200, izvlacenje("")); return true;
  }

  if (put === "/admin/stranice") { posalji(res, 200, stranice()); return true; }

  vodi(res, "/admin"); return true;
}

module.exports = { ruta, sacuvajUpit, ukljucen };
