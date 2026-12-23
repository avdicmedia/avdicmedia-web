// Prazan hosting za avdicmedia.ba: ovdje dolazi novi projekat.
const http = require('http');
const html = '<!doctype html><html lang="bs"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>avdicmedia.ba</title></head><body></body></html>';
http.createServer((req, res) => {
  const ok = req.url.split('?')[0] === '/';
  res.writeHead(ok ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' });
  res.end(ok ? html : '');
}).listen(process.env.PORT || 3000, '0.0.0.0');
