// Produce one immutable Docker v2 image from the checked Go binary and browser bundle.
// The build job has no access to Docker, the cluster API, or application secrets.
const fs = require('node:fs');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { createGzip } = require('node:zlib');

async function assemble() {
  fs.cpSync('/go', '/tmp/root', {recursive: true});
  fs.cpSync('/web/web', '/tmp/root/app/web', {recursive: true});
  fs.accessSync('/tmp/root/app/bin/server', fs.constants.X_OK);
  fs.accessSync('/tmp/root/app/web/index.html');
  fs.chmodSync('/tmp/root/tmp', 0o1777);
  execFileSync('tar', ['-cf', '/tmp/app.tar', '-C', '/tmp/root', 'app', 'etc', 'tmp', 'usr']);
  const hash = () => crypto.createHash('sha256');
  const raw = hash(), compressed = hash();
  const input = fs.createReadStream('/tmp/app.tar');
  input.on('data', (data) => raw.update(data));
  const gzip = createGzip({level: 3});
  gzip.on('data', (data) => compressed.update(data));
  await pipeline(input, gzip, fs.createWriteStream('/repo/build-' + process.env.RUN));
  const layer = 'sha256:' + compressed.digest('hex');
  fs.renameSync('/repo/build-' + process.env.RUN, '/repo/' + layer);
  function save(value) {
    const body = JSON.stringify(value);
    const digest = 'sha256:' + hash().update(body).digest('hex');
    fs.writeFileSync('/repo/' + digest, body);
    return {digest, size: Buffer.byteLength(body)};
  }
  const config = save({
    architecture: 'amd64', os: 'linux',
    config: {User: '1000:1000', WorkingDir: '/app', Entrypoint: ['/app/bin/server'],
      Cmd: ['-c', '/app/configs'], Env: ['TZ=Asia/Shanghai', 'HOME=/tmp'],
      Labels: {'org.opencontainers.image.revision': process.env.SOURCE}},
    rootfs: {type: 'layers', diff_ids: ['sha256:' + raw.digest('hex')]},
    history: [{created_by: 'OntoPanda in-cluster release'}],
  });
  const manifest = save({
    schemaVersion: 2, mediaType: 'application/vnd.docker.distribution.manifest.v2+json',
    config: {mediaType: 'application/vnd.docker.container.image.v1+json', ...config},
    layers: [{mediaType: 'application/vnd.docker.image.rootfs.diff.tar.gzip',
      digest: layer, size: fs.statSync('/repo/' + layer).size}],
  });
  console.log(manifest.digest);
}
assemble().catch((error) => { console.error(error); process.exitCode = 1; });
