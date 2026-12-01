/**
 * Serves dist/ under the published path, so `npm run serve` reproduces production.
 *
 * Serving dist/ at the host root would hide the very fault that broke this site
 * once: links written as '/assets/news.css' resolve at a root and 404 on a project
 * site. Mounting at the prefix makes a local look identical to the real address.
 *
 *   node tools/serve.js [--port 8080]
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const site = JSON.parse(fs.readFileSync(path.join(root, 'site.json'), 'utf8'));
const prefix = new URL(site.baseUrl).pathname.replace(/\/+$/, '') + '/';
const dir = path.join(root, 'dist');

let port = 8080;
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--port') port = Number(process.argv[++i]);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

http.createServer((req, res) => {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);

  if (urlPath === prefix.replace(/\/$/, '')) {
    res.writeHead(301, { Location: prefix });
    return res.end();
  }
  if (!urlPath.startsWith(prefix)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found. This site is published under ' + prefix + '\n'
        + 'Try http://localhost:' + port + prefix + '\n');
  }

  const rel = urlPath.slice(prefix.length);
  let file = path.join(dir, rel);
  if (rel === '' || (fs.existsSync(file) && fs.statSync(file).isDirectory())) {
    file = path.join(file, 'index.html');
  }
  if (!fs.existsSync(file)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found: ' + urlPath + '\n');
  }

  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(port, () => {
  console.log('serve: http://localhost:' + port + prefix);
});
