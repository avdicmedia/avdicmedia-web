// Avdić Media: dvije jezičke verzije iz jednog servera.
//   avdicmedia.ba  -> public/bs (bosanski)      avdicmedia.com -> public/en (engleski)
//   css, js i slike su zajednički (public/css, public/js, public/img).
// Slanje upita s formi: POST /posalji.
// Postavke (varijable okoline): RECAPTCHA_SECRET, SMTP_USER, SMTP_PASS; opcionalno SMTP_HOST, SMTP_PORT,
// MAIL_TO, MAIL_FROM i SITE_LANG (bs ili en, ako jezik ne treba zavisiti od domene).
const admin = require("./admin");
const http = require("http"), https = require("https"), fs = require("fs"), path = require("path"), zlib = require("zlib");

// vrijednosti iz .env znaju doći s razmakom, navodnicima ili znakom novog reda na kraju
for (const k of ["RECAPTCHA_SECRET", "SMTP_USER", "SMTP_PASS", "SMTP_HOST", "SMTP_PORT", "MAIL_TO", "MAIL_FROM", "SITE_LANG"]) {
  if (process.env[k] != null) process.env[k] = String(process.env[k]).trim().replace(/^(["'])(.*)\1$/, "$2").trim();
}
if (process.env.SMTP_PASS) process.env.SMTP_PASS = process.env.SMTP_PASS.replace(/\s+/g, "");

const ROOT = path.join(__dirname, "public");
const LANGS = ["bs", "en"];
const DOMAINS = { bs: "avdicmedia.ba", en: "avdicmedia.com" };
const SLUGS = JSON.parse(fs.readFileSync(path.join(ROOT, "slugs.json"), "utf8")); // bosanska adresa -> engleska
const OTHER_NAME = { en: SLUGS, bs: Object.fromEntries(Object.entries(SLUGS).map(([b, e]) => [e, b])) };
const langOf = host => LANGS.includes(process.env.SITE_LANG) ? process.env.SITE_LANG : (host.endsWith(".ba") ? "bs" : "en");
const PHONE = "+387 62 065 772";
const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon",
};
const TEXT = new Set([".html", ".css", ".js", ".txt", ".xml", ".json", ".svg"]);
const SHARED = /^\/(css|js|img)\//;
const SEC = {
  "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "content-security-policy": [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: https://images.unsplash.com",
    "frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/",
    "connect-src 'self' https://www.google.com/recaptcha/",
    "form-action 'self'", "base-uri 'self'", "object-src 'none'", "frame-ancestors 'none'",
  ].join("; "),
};
const NOT_FOUND = {};
for (const l of LANGS) NOT_FOUND[l] = fs.readFileSync(path.join(ROOT, l, "404.html"), "utf8").replace("<head>", '<head>\n\t<base href="/">');
const gz = new Map();

const MSG = {
  bs: {
    sent: "Hvala! Vaš upit je poslan. Javit ćemo vam se u roku od jednog radnog dana.", sentShort: "Hvala! Vaš upit je poslan.",
    required: "Upišite ime i prezime, telefon i e-mail.", email: "E-mail adresa nije ispravna.", robot: "Potvrdite da niste robot.",
    setup: "Forma još nije podešena. Pozovite nas na " + PHONE + ".", many: "Previše pokušaja. Pokušajte ponovo za nekoliko minuta.",
    captcha: "Provjera „Nisam robot\" nije uspjela. Pokušajte ponovo.", fail: "Poruka nije poslana. Pozovite nas na " + PHONE + ".", bad: "Neispravan zahtjev.",
  },
  en: {
    sent: "Thank you! Your inquiry has been sent. We will get back to you within one business day.", sentShort: "Thank you! Your inquiry has been sent.",
    required: "Please enter your full name, phone and e-mail.", email: "The e-mail address is not valid.", robot: "Please confirm you are not a robot.",
    setup: "The form is not set up yet. Call us at " + PHONE + ".", many: "Too many attempts. Please try again in a few minutes.",
    captcha: "The “I'm not a robot” check failed. Please try again.", fail: "Your message was not sent. Call us at " + PHONE + ".", bad: "Invalid request.",
  },
};

function send(req, res, status, headers, body) {
  res.writeHead(status, { ...SEC, ...headers });
  res.end(req.method === "HEAD" ? undefined : body);
}
function json(req, res, status, ok, message) {
  send(req, res, status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, JSON.stringify({ ok, message }));
}
function notFound(req, res, lang) {
  send(req, res, 404, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }, NOT_FOUND[lang]);
}
function serveFile(req, res, file, p, lang) {
  fs.readFile(file, (err, buf) => {
    if (err) return notFound(req, res, lang);
    const ext = path.extname(file).toLowerCase();
    const headers = {
      "content-type": TYPES[ext] || "application/octet-stream",
      "cache-control": p.startsWith("/img/") ? "public, max-age=2592000" : (ext === ".css" || ext === ".js") ? "public, max-age=3600" : "no-cache",
    };
    if (ext === ".html") headers["content-language"] = lang;
    if (TEXT.has(ext) && /\bgzip\b/.test(String(req.headers["accept-encoding"] || ""))) {
      const key = file + ":" + buf.length;
      if (!gz.has(key)) gz.set(key, zlib.gzipSync(buf));
      buf = gz.get(key); headers["content-encoding"] = "gzip"; headers["vary"] = "Accept-Encoding";
    }
    send(req, res, 200, headers, buf);
  });
}

// ---------- forme ----------
const hits = new Map(); // IP -> vremena zadnjih slanja
function tooMany(ip) {
  const now = Date.now(), list = (hits.get(ip) || []).filter(t => now - t < 10 * 60 * 1000);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 5;
}
const oneLine = (v, max) => String(v || "").replace(/[\r\n\0]+/g, " ").trim().slice(0, max);
function verifyCaptcha(token, ip) {
  return new Promise(resolve => {
    const body = new URLSearchParams({ secret: process.env.RECAPTCHA_SECRET, response: token, remoteip: ip }).toString();
    const r = https.request("https://www.google.com/recaptcha/api/siteverify",
      { method: "POST", timeout: 10000, headers: { "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(body) } },
      resp => { let d = ""; resp.on("data", c => d += c); resp.on("end", () => { try { const j = JSON.parse(d); resolve(j.success === true ? "" : "google:" + (j["error-codes"] || []).join(",")); } catch { resolve("odgovor:" + resp.statusCode); } }); });
    r.on("error", e => resolve("mreza:" + (e && e.code))); r.on("timeout", () => { r.destroy(); resolve("mreza:timeout"); });
    r.end(body);
  });
}
function handleForm(req, res, hostLang) {
  const ip = oneLine(String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0], 60);
  let raw = "", tooBig = false;
  req.on("data", c => { raw += c; if (raw.length > 30000) { tooBig = true; req.destroy(); } });
  req.on("end", async () => {
    if (tooBig) return;
    let M = MSG[hostLang];
    try {
      const f = new URLSearchParams(raw);
      const lang = LANGS.includes(f.get("jezik")) ? f.get("jezik") : hostLang;
      M = MSG[lang];
      if (oneLine(f.get("website"), 10)) return json(req, res, 200, true, M.sentShort); // skriveno polje: robot
      const ime = oneLine(f.get("ime"), 120), telefon = oneLine(f.get("telefon"), 60), email = oneLine(f.get("email"), 160);
      const firma = oneLine(f.get("tvrtka"), 160), usluga = oneLine(f.get("usluga"), 160), stranica = oneLine(f.get("stranica"), 200);
      const poruka = String(f.get("opis") || f.get("poruka") || "").replace(/\0/g, "").trim().slice(0, 5000);
      if (!ime || !telefon || !email) return json(req, res, 422, false, M.required);
      if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return json(req, res, 422, false, M.email);
      const token = String(f.get("g-recaptcha-response") || "").slice(0, 4000);
      if (!token) return json(req, res, 422, false, M.robot);
      if (!process.env.RECAPTCHA_SECRET || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
        console.error("Forma nije podešena: nedostaje RECAPTCHA_SECRET, SMTP_USER ili SMTP_PASS.");
        return json(req, res, 500, false, M.setup);
      }
      if (tooMany(ip)) return json(req, res, 429, false, M.many);
      const captchaError = await verifyCaptcha(token, ip);
      if (captchaError) {
        console.error("reCAPTCHA provjera nije prošla:", captchaError, "| dužina tokena:", token.length, "| dužina ključa:", process.env.RECAPTCHA_SECRET.length);
        res.setHeader("x-captcha-error", captchaError.replace(/[^a-z0-9:,_-]/gi, ""));
        return json(req, res, 422, false, M.captcha);
      }

      const port = Number(process.env.SMTP_PORT || 465);
      const mailer = require("nodemailer").createTransport({
        host: process.env.SMTP_HOST || "smtp.gmail.com", port, secure: port === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      });
      const site = DOMAINS[lang];
      await mailer.sendMail({
        from: { name: "Upit sa sajta " + site, address: process.env.MAIL_FROM || process.env.SMTP_USER },
        to: process.env.MAIL_TO || process.env.SMTP_USER, replyTo: { name: ime, address: email },
        subject: "Novi upit (" + site + "): " + ime + (usluga ? " (" + usluga + ")" : ""),
        text: "Novi upit sa web stranice " + site + (lang === "en" ? " (engleska verzija)" : "") + "\n\nIme i prezime: " + ime + "\nTelefon: " + telefon + "\nE-mail: " + email
          + (firma ? "\nFirma: " + firma : "") + (usluga ? "\nZanima ga/je: " + usluga : "") + (stranica ? "\nPoslano sa stranice: " + stranica : "")
          + "\n\nPoruka:\n" + (poruka || "(bez poruke)") + "\n",
      });
      admin.sacuvajUpit({
        ime, telefon, email, firma, usluga, stranica, poruka, sajt: site, jezik: lang,
        besplatna: /besplatn|free website|free-website/i.test(usluga + " " + stranica),
      });
      json(req, res, 200, true, M.sent);
    } catch (e) {
      console.error("Slanje upita nije uspjelo:", e && e.message);
      json(req, res, 500, false, M.fail);
    }
  });
}

// ---------- server ----------
const OLD_SERVICE = {
  "web-dizajn": "izrada-web-stranica", "izrada-web-stranica": "izrada-web-stranica", "web-shop": "izrada-web-trgovina", "izrada-web-shopa": "izrada-web-trgovina",
  "instagram-marketing": "vodjenje-drustvenih-mreza", "social-media-marketing": "vodjenje-drustvenih-mreza", "facebook-marketing": "vodjenje-drustvenih-mreza",
  "google-ads": "oglasavanje-na-internetu", "meta-ads": "oglasavanje-na-internetu", "oglasavanje": "oglasavanje-na-internetu",
  "seo-optimizacija": "seo-optimizacija", "seo": "seo-optimizacija",
  "branding": "brendiranje-i-dizajn", "dizajn-ambalaze": "brendiranje-i-dizajn", "graficki-dizajn": "brendiranje-i-dizajn", "logo-dizajn": "brendiranje-i-dizajn",
};
const OLD_TOOL = { "rjecnik-marketinga": "alat-rjecnik-marketinga", "roas-kalkulator": "alat-roas-kalkulator", "dimenzije-objava": "alat-dimenzije-objava" };
// vraća novu bosansku adresu (bez kose crte na početku) za adresu starog sajta, ili null
function legacy(p) {
  const q = p.replace(/\.html$/, "").replace(/\/+$/, "");
  let m;
  if ((m = /^\/blog\/([a-z0-9-]+)$/.exec(q))) return fs.existsSync(path.join(ROOT, "bs", "blog-" + m[1] + ".html")) ? "blog-" + m[1] : "blog";
  if ((m = /^\/usluge\/([a-z0-9-]+)$/.exec(q))) return OLD_SERVICE[m[1]] || "usluge";
  if (/^\/klijenti(\/[a-z0-9-]+)?$/.test(q) || /^\/reference(\/[a-z0-9-]+)?$/.test(q)) return "portfolio";
  if ((m = /^\/resursi(?:\/([a-z0-9-]+))?$/.exec(q))) return OLD_TOOL[m[1]] || "besplatni-alati";
  if (q === "/politika-privatnosti") return "zastita-licnih-podataka";
  return null;
}

http.createServer((req, res) => {
  let host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().split(":")[0].toLowerCase();
  if (host.startsWith("www.") && Object.values(DOMAINS).includes(host.slice(4))) {
    res.writeHead(301, { location: "https://" + host.slice(4) + (req.url.startsWith("/") ? req.url : "/") });
    return res.end();
  }
  const lang = langOf(host);
  let p;
  try { p = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { res.writeHead(400); return res.end(); }

  if (p === "/posalji") {
    if (req.method !== "POST") return json(req, res, 405, false, MSG[lang].bad);
    return handleForm(req, res, lang);
  }
  if (p === "/admin" || p.startsWith("/admin/")) return void admin.ruta(req, res, p);
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405, { allow: "GET, HEAD" }); return res.end(); }

  const query = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
  if (p === "/index.html" || p === "/index") { res.writeHead(301, { location: "/" + query }); return res.end(); }
  const asked = p;
  if (p === "/favicon.ico") p = "/img/favicon.ico";
  if (p === "/") p = "/index.html";
  else if (!path.extname(p)) p = p.replace(/\/$/, "") + ".html"; // /usluge -> usluge.html (adrese su bez .html)

  // adrese starog sajta (bio je na bosanskom) -> ista tema na novom bosanskom sajtu
  const old = legacy(asked);
  if (old !== null) {
    res.writeHead(301, { location: (lang === "bs" ? "/" : "https://avdicmedia.ba/") + old });
    return res.end();
  }

  const dir = SHARED.test(p) ? ROOT : path.join(ROOT, lang);
  const file = path.join(dir, p);
  if (!file.startsWith(dir + path.sep) || p === "/404.html" || p === "/slugs.json") return notFound(req, res, lang);
  if (!SHARED.test(p) && p.endsWith(".html") && !fs.existsSync(file)) {
    // adresa iz druge jezičke verzije (npr. /usluge.html na engleskoj domeni) -> ista stranica na ovom jeziku
    const name = OTHER_NAME[lang][p.slice(1)];
    if (name) { res.writeHead(301, { location: "/" + name.replace(/\.html$/, "") + query }); return res.end(); }
  }
  // stara adresa s .html ili s kosom crtom na kraju -> ista stranica bez nastavka
  if (!SHARED.test(p) && !/^\/google[0-9a-f]+\.html$/.test(p) && p.endsWith(".html") && asked !== "/" && (asked.endsWith(".html") || asked.endsWith("/")) && fs.existsSync(file)) {
    res.writeHead(301, { location: p.slice(0, -5) + query }); return res.end();
  }
  serveFile(req, res, file, p, lang);
}).listen(process.env.PORT || 3000, "0.0.0.0", () => console.log("Radi na portu " + (process.env.PORT || 3000)));
