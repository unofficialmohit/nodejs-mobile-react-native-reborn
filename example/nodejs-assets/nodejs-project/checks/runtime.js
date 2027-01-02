const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const dns = require('node:dns');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { Worker } = require('node:worker_threads');
const { app } = require('rn-bridge');

const root = path.join(__dirname, '..');

function assertWritable(directory) {
  const file = path.join(directory, `check-${process.pid}.txt`);
  fs.writeFileSync(file, 'text');
  assert.equal(fs.readFileSync(file, 'utf8'), 'text');
  fs.rmSync(file);
}

module.exports = {
  'platform': () => {
    assert.match(process.platform, /^(android|ios)$/);
    return `${process.platform}-${process.arch}`;
  },
  'Intl and Unicode expressions': () => {
    assert.match('é', /^\p{L}$/u);
    return new Intl.NumberFormat('en-US').format(1234567.89);
  },
  'Web Crypto': async () => {
    const digest = await crypto.subtle.digest('SHA-256', Buffer.from('abc'));
    assert.match(Buffer.from(digest).toString('hex'), /^ba7816bf/);
  },
  'http server and fetch': async () => {
    const server = http.createServer((_request, response) =>
      response.end('hello')
    );
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}`;
    assert.equal(await (await fetch(url)).text(), 'hello');
    server.closeAllConnections();
    server.close();
  },
  // dns.lookup() asks the system. These ask the DNS servers of the phone, which
  // Node.js has to know for that.
  'dns.resolveMx': async () => {
    const servers = dns.getServers();
    assert.notDeepEqual(servers, ['127.0.0.1'], 'only 127.0.0.1 is known');
    const records = await dns.promises.resolveMx('gmail.com');
    assert.ok(records.length > 0);
    assert.match(records[0].exchange, /google\.com$/);
    return `${records.length} records, ${servers.length} servers`;
  },
  'node:sqlite': () => {
    const { DatabaseSync } = require('node:sqlite');
    const database = new DatabaseSync(':memory:');
    assert.equal(database.prepare('SELECT 1 + 1 AS sum').get().sum, 2);
    database.close();
  },
  'writable directories': () => {
    assertWritable(app.datadir());
    assertWritable(os.tmpdir());
    assertWritable(process.cwd());
  },
  'hidden, underscore and gz files': () => {
    const read = (file) => fs.readFileSync(path.join(root, file));
    assert.equal(read('_underscore/file.txt').toString(), 'underscore\n');
    assert.equal(read('.hidden/file.txt').toString(), 'hidden\n');
    assert.equal(zlib.gunzipSync(read('data.txt.gz')).toString(), 'compressed');
  },
  'ES modules': async () => {
    assert.equal((await import('../esm.mjs')).usesSameBridge, true);
  },
  'bridge from the package name': () => {
    const bridge = require('nodejs-mobile-react-native-reborn/rn-bridge');
    assert.equal(bridge, require('rn-bridge'));
    assert.equal(bridge.app.datadir(), app.datadir());
  },
  'worker threads': async () => {
    const worker = new Worker(path.join(root, 'worker.js'), {
      workerData: 'hello',
    });
    const code = await new Promise((resolve, reject) =>
      worker.once('error', reject).once('exit', resolve)
    );
    assert.equal(code, 0);
  },
  'deep recursion throws': () => {
    const recurse = () => recurse() + 1;
    assert.throws(recurse, RangeError);
  },
  'native addon': () => {
    assert.equal(require('../addons/hello').add(2, 3), 5);
  },
};
