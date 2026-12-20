import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';

/**
 * A reverse proxy in front of one live source (a dev server, a harness, a
 * deployed site). It exists for two reasons: to drop the headers that forbid
 * framing, and to add the frame agent to every HTML page so elements of a
 * live screen can be picked and commented on.
 *
 * @returns {Promise<{port: number, close: () => void}>}
 */
/**
 * `onDown` is called when the app does not answer. If it returns a label, the
 * app is being started: the page says so and loads again by itself.
 */
export function createProxy({ origin, agentUrl, onDown }) {
  const target = new URL(origin);
  const secure = target.protocol === 'https:';
  const port = +target.port || (secure ? 443 : 80);
  const client = secure ? https : http;
  const tag = `<script src="${agentUrl}" data-taste></script>`;

  const STATIC_EXT = /\.(?:js|mjs|css|woff2?|ttf|otf|png|jpe?g|webp|gif|svg|avif|ico|map|json)(?:[?#]|$)/i;
  const server = http.createServer((req, res) => {
    const headers = { ...req.headers, host: target.host };
    const wantHtml = !STATIC_EXT.test(req.url || '') && (!req.headers.accept || req.headers.accept.includes('text/html') || req.headers.accept.includes('*/*'));
    if (wantHtml) headers['accept-encoding'] = 'identity';
    delete headers.origin;
    delete headers.referer;
    const up = client.request({ hostname: target.hostname, port, path: req.url, method: req.method, headers }, (r) => {
      const h = { ...r.headers };
      delete h['x-frame-options'];
      delete h['content-security-policy'];
      delete h['content-security-policy-report-only'];
      if (h.location) h.location = h.location.replace(target.origin, `http://127.0.0.1:${server.address().port}`);
      if (!/text\/html/.test(h['content-type'] || '')) {
        res.writeHead(r.statusCode, h);
        return r.pipe(res);
      }
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => {
        if (res.writableEnded || res.destroyed) return;
        let body = Buffer.concat(chunks).toString('utf8');
        const i = body.search(/<\/head>/i);
        body = i < 0 ? tag + body : body.slice(0, i) + tag + body.slice(i);
        delete h['content-length'];
        delete h['transfer-encoding'];
        res.writeHead(r.statusCode, { ...h, 'content-length': Buffer.byteLength(body) });
        res.end(body);
      });
    });
    req.on('close', () => {
      if (!res.writableEnded) up.destroy();
    });
    up.on('error', (e) => {
      if (res.headersSent) return res.destroy();
      const starting = onDown?.();
      const page = (title, detail, head = '') =>
        `${head}<body style="margin:0;display:grid;place-items:center;height:100vh;font:13px/1.5 -apple-system,system-ui,sans-serif;color:#666;background:#fafafa"><div style="max-width:340px;text-align:center"><p style="color:#111;font-weight:600;margin:0 0 4px">${title}</p><p style="margin:0">${detail}</p></div>${tag}</body>`;
      res.writeHead(502, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        starting
          ? page(`Starting ${starting}`, 'This screen appears when the app is up.', '<meta http-equiv="refresh" content="2">')
          : page(`${target.host} is not responding`, `Start the app this screen comes from, then reload the screen.<br><span style="color:#999">${e.code || e.message}</span>`),
      );
    });
    req.pipe(up);
  });

  // WebSocket upgrades (hot reload) are piped through untouched.
  server.on('upgrade', (req, socket, head) => {
    const up = (secure ? tls : net).connect({ host: target.hostname, port, servername: target.hostname }, () => {
      const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i];
        lines.push(`${k}: ${k.toLowerCase() === 'host' ? target.host : req.rawHeaders[i + 1]}`);
      }
      up.write(lines.join('\r\n') + '\r\n\r\n');
      if (head?.length) up.write(head);
      socket.pipe(up).pipe(socket);
    });
    const end = () => {
      socket.destroy();
      up.destroy();
    };
    up.on('error', end);
    socket.on('error', end);
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () =>
      resolve({
        port: server.address().port,
        close: () => {
          server.closeAllConnections?.();
          server.close();
        },
      }),
    );
  });
}
