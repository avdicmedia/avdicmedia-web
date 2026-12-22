// avdicmedia.com: privremena stranica "u izradi" (isto ponašanje kao raniji Cloudflare Worker).
// avdicmedia.ba i www adrese se preusmjeravaju na https://avdicmedia.com
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8",
  ".webp": "image/webp", ".png": "image/png", ".ico": "image/x-icon" };
const SEC = {
  "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; form-action 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
};
const PAGE = fs.readFileSync(path.join(ROOT, "uskoro.html"));
const FILES = /^\/(assets\/|favicon\.ico$|robots\.txt$|sitemap\.xml$)/;

http.createServer((req, res) => {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().split(":")[0].toLowerCase();
  if (/^(www\.)?avdicmedia\.ba$/.test(host) || host === "www.avdicmedia.com") {
    // 302 dok se novi sajt ne objavi; tada promijeniti u 301
    const target = req.url.startsWith("/") ? req.url : "/";
    res.writeHead(302, { location: "https://avdicmedia.com" + target });
    return res.end();
  }
  let p;
  try { p = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { res.writeHead(400); return res.end(); }
  if (FILES.test(p)) {
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
    return fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404, SEC); return res.end(); }
      res.writeHead(200, { ...SEC, "content-type": TYPES[path.extname(file)] || "application/octet-stream",
        "cache-control": p.startsWith("/assets/") ? "public, max-age=2592000" : "no-cache" });
      res.end(req.method === "HEAD" ? undefined : buf);
    });
  }
  // 503 + Retry-After: posjetilac vidi stranicu, a Google zna da je zastoj privremen
  res.writeHead(503, { ...SEC, "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "86400" });
  res.end(req.method === "HEAD" ? undefined : PAGE);
}).listen(process.env.PORT || 3000, "0.0.0.0", () => console.log("Radi na portu " + (process.env.PORT || 3000)));
