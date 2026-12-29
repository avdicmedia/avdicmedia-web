// Statični sajt iz foldera public/ + slanje upita s formi (POST /posalji).
// Postavke (varijable okoline): RECAPTCHA_SECRET, SMTP_USER, SMTP_PASS, opcionalno SMTP_HOST, SMTP_PORT, MAIL_TO, MAIL_FROM.
const http = require("http"), https = require("https"), fs = require("fs"), path = require("path"), zlib = require("zlib");

// vrijednosti iz .env znaju doći s razmakom, navodnicima ili znakom novog reda na kraju
for (const k of ["RECAPTCHA_SECRET", "SMTP_USER", "SMTP_PASS", "SMTP_HOST", "SMTP_PORT", "MAIL_TO", "MAIL_FROM"]) {
  if (process.env[k] != null) process.env[k] = String(process.env[k]).trim().replace(/^(["'])(.*)\1$/, "$2").trim();
}
if (process.env.SMTP_PASS) process.env.SMTP_PASS = process.env.SMTP_PASS.replace(/\s+/g, "");
const ROOT = path.join(__dirname, "public");
const DOMAIN = process.env.SITE_DOMAIN || "avdicmedia.com";
const PHONE = "+387 62 065 772";
const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon",
};
const TEXT = new Set([".html", ".css", ".js", ".txt", ".xml", ".json", ".svg"]);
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
// stare adrese -> nove
const MOVED = {
  "/index.html": "/", "/blog/": "/blog.html", "/blog/index.html": "/blog.html", "/blog": "/blog.html",
  "/resursi/roas-kalkulator.html": "/alat-roas-kalkulator.html", "/resursi/dimenzije-objava.html": "/alat-dimenzije-objava.html",
  "/resursi/rjecnik-marketinga.html": "/alat-rjecnik-marketinga.html", "/resursi/": "/besplatni-alati.html", "/resursi/index.html": "/besplatni-alati.html",
  "/kontakt/": "/kontakt.html", "/usluge/": "/usluge.html", "/portfolio/": "/portfolio.html", "/o-nama/": "/o-nama.html",
};
const NOT_FOUND = fs.readFileSync(path.join(ROOT, "404.html"), "utf8").replace("<head>", '<head>\n\t<base href="/">');
const gz = new Map();

function send(req, res, status, headers, body) {
  res.writeHead(status, { ...SEC, ...headers });
  res.end(req.method === "HEAD" ? undefined : body);
}
function json(req, res, status, ok, message) {
  send(req, res, status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, JSON.stringify({ ok, message }));
}
function notFound(req, res) {
  send(req, res, 404, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }, NOT_FOUND);
}
function serveFile(req, res, file, p) {
  fs.readFile(file, (err, buf) => {
    if (err) return notFound(req, res);
    const ext = path.extname(file).toLowerCase();
    const headers = {
      "content-type": TYPES[ext] || "application/octet-stream",
      "cache-control": p.startsWith("/img/") ? "public, max-age=2592000" : (ext === ".css" || ext === ".js") ? "public, max-age=3600" : "no-cache",
    };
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
function handleForm(req, res) {
  const ip = oneLine(String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0], 60);
  const fail = "Poruka nije poslana. Pozovite nas na " + PHONE + ".";
  let raw = "", tooBig = false;
  req.on("data", c => { raw += c; if (raw.length > 30000) { tooBig = true; req.destroy(); } });
  req.on("end", async () => {
    if (tooBig) return;
    try {
      const f = new URLSearchParams(raw);
      if (oneLine(f.get("website"), 10)) return json(req, res, 200, true, "Hvala! Vaš upit je poslan."); // skriveno polje: robot
      const ime = oneLine(f.get("ime"), 120), telefon = oneLine(f.get("telefon"), 60), email = oneLine(f.get("email"), 160);
      const firma = oneLine(f.get("tvrtka"), 160), usluga = oneLine(f.get("usluga"), 160), stranica = oneLine(f.get("stranica"), 200);
      const poruka = String(f.get("opis") || f.get("poruka") || "").replace(/\0/g, "").trim().slice(0, 5000);
      if (!ime || !telefon || !email) return json(req, res, 422, false, "Upišite ime i prezime, telefon i e-mail.");
      if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return json(req, res, 422, false, "E-mail adresa nije ispravna.");
      const token = String(f.get("g-recaptcha-response") || "").slice(0, 4000);
      if (!token) return json(req, res, 422, false, "Potvrdite da niste robot.");
      if (!process.env.RECAPTCHA_SECRET || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
        console.error("Forma nije podešena: nedostaje RECAPTCHA_SECRET, SMTP_USER ili SMTP_PASS.");
        return json(req, res, 500, false, "Forma još nije podešena. Pozovite nas na " + PHONE + ".");
      }
      if (tooMany(ip)) return json(req, res, 429, false, "Previše pokušaja. Pokušajte ponovo za nekoliko minuta.");
      const captchaError = await verifyCaptcha(token, ip);
      if (captchaError) {
        console.error("reCAPTCHA provjera nije prošla:", captchaError, "| dužina tokena:", token.length, "| dužina ključa:", process.env.RECAPTCHA_SECRET.length);
        res.setHeader("x-captcha-error", captchaError.replace(/[^a-z0-9:,_-]/gi, ""));
        return json(req, res, 422, false, "Provjera „Nisam robot\" nije uspjela. Pokušajte ponovo.");
      }

      const port = Number(process.env.SMTP_PORT || 465);
      const mailer = require("nodemailer").createTransport({
        host: process.env.SMTP_HOST || "smtp.gmail.com", port, secure: port === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      });
      await mailer.sendMail({
        from: { name: "Upit sa sajta", address: process.env.MAIL_FROM || process.env.SMTP_USER },
        to: process.env.MAIL_TO || process.env.SMTP_USER, replyTo: { name: ime, address: email },
        subject: "Novi upit sa sajta: " + ime + (usluga ? " (" + usluga + ")" : ""),
        text: "Novi upit sa web stranice\n\nIme i prezime: " + ime + "\nTelefon: " + telefon + "\nE-mail: " + email
          + (firma ? "\nFirma: " + firma : "") + (usluga ? "\nZanima ga/je: " + usluga : "") + (stranica ? "\nPoslano sa stranice: " + stranica : "")
          + "\n\nPoruka:\n" + (poruka || "(bez poruke)") + "\n",
      });
      json(req, res, 200, true, "Hvala! Vaš upit je poslan. Javit ćemo vam se u roku od jednog radnog dana.");
    } catch (e) {
      console.error("Slanje upita nije uspjelo:", e && e.message);
      json(req, res, 500, false, fail);
    }
  });
}

// ---------- server ----------
http.createServer((req, res) => {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().split(":")[0].toLowerCase();
  if (host === "www." + DOMAIN) {
    res.writeHead(301, { location: "https://" + DOMAIN + (req.url.startsWith("/") ? req.url : "/") });
    return res.end();
  }
  let p;
  try { p = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { res.writeHead(400); return res.end(); }

  if (p === "/posalji") {
    if (req.method !== "POST") return json(req, res, 405, false, "Neispravan zahtjev.");
    return handleForm(req, res);
  }
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405, { allow: "GET, HEAD" }); return res.end(); }

  if (MOVED[p]) { res.writeHead(301, { location: MOVED[p] }); return res.end(); }
  const old = /^\/blog\/([a-z0-9-]+)\.html$/.exec(p); // stare adrese članaka
  if (old) { res.writeHead(301, { location: "/blog-" + old[1] + ".html" }); return res.end(); }

  if (p === "/") p = "/index.html";
  else if (!path.extname(p)) p = p.replace(/\/$/, "") + ".html"; // /usluge -> usluge.html
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT + path.sep) || p === "/404.html") return notFound(req, res);
  serveFile(req, res, file, p);
}).listen(process.env.PORT || 3000, "0.0.0.0", () => console.log("Radi na portu " + (process.env.PORT || 3000)));
