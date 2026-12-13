// Read-only, digest-only endpoint for the single-node development cluster.
const fs = require('node:fs');
const http = require('node:http');
http.createServer((req, res) => {
  res.setHeader('Docker-Distribution-Api-Version', 'registry/2.0');
  if (!['HEAD', 'GET'].includes(req.method)) return res.writeHead(405).end();
  if (req.url === '/v2/') return res.end('{}');
  const m = req.url.match(/^\/v2\/ontopanda\/(blobs|manifests)\/(sha256:[a-f0-9]{64})$/);
  if (!m) return res.writeHead(404).end();
  const file = '/repo/' + m[2];
  const stat = fs.statSync(file, {throwIfNoEntry: false});
  if (!stat?.isFile()) return res.writeHead(404).end();
  res.setHeader('Docker-Content-Digest', m[2]);
  res.setHeader('Content-Length', stat.size);
  res.setHeader('Content-Type', m[1] === 'manifests'
    ? 'application/vnd.docker.distribution.manifest.v2+json' : 'application/octet-stream');
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}).listen(5000, '0.0.0.0');
