// thevillage.test → localhost:8787. A dumb pipe on port 80 so the game lives
// on a real-looking domain in dev. No caching, no rewriting, no cleverness.
import { createServer, request } from 'node:http';
createServer((req, res) => {
  const up = request(
    { host: '127.0.0.1', port: 8787, path: req.url, method: req.method, headers: req.headers },
    (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); },
  );
  up.on('error', () => {
    // An upstream error AFTER headers went out used to throw
    // ERR_HTTP_HEADERS_SENT and take the whole proxy down - which is exactly
    // how thevillage.test kept going dark. Found by the map reviewer.
    if (res.headersSent) { res.destroy(); return; }
    res.writeHead(502); res.end('world unreachable');
  });
  req.pipe(up);
}).listen(80, '127.0.0.1', () => console.log('thevillage.test proxy: 127.0.0.1:80 -> :8787 (loopback only)'));
