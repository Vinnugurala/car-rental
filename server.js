const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const api = require('./lib/local-api-handler');

const root = __dirname;
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8'
};

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) return api(req, res);

  const requested = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const target = path.resolve(root, `.${requested}`);
  if (!target.startsWith(`${root}${path.sep}`)) return res.writeHead(403).end('Forbidden');

  fs.readFile(target, (error, content) => {
    if (error) return res.writeHead(404).end('Not found');
    res.writeHead(200, {
      'Content-Type': mime[path.extname(target)] || 'application/octet-stream'
    });
    res.end(content);
  });
}).listen(Number(process.env.PORT) || 4173, '0.0.0.0', () => {
  console.log(`Thapallem Drive listening on port ${Number(process.env.PORT) || 4173}`);
});
