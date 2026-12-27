const fs = require('node:fs');
const path = require('node:path');
const { app, channel } = require('rn-bridge');

const checksDir = path.join(__dirname, 'checks');

async function runChecks() {
  const results = [];
  for (const file of fs.readdirSync(checksDir).sort()) {
    const checks = require(path.join(checksDir, file));
    for (const [name, check] of Object.entries(checks)) {
      try {
        const detail = await check();
        results.push({ name, ok: true, detail: String(detail ?? '') });
      } catch (error) {
        results.push({ name, ok: false, detail: error.stack ?? String(error) });
      }
    }
  }
  return results;
}

channel.on('echo', (...args) => channel.post('echo', ...args));
channel.on('start-info', () =>
  channel.post('start-info', {
    args: process.argv.slice(2),
    env: process.env.EXAMPLE_VALUE,
  })
);
channel.on('run-checks', async () => channel.post('checks', await runChecks()));
channel.on('report', (report) => {
  const file = path.join(app.datadir(), 'self-test.json');
  fs.writeFileSync(file, JSON.stringify(report, null, 2));
  for (const { name, ok, detail } of report) {
    console.log(`SELF-TEST ${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
  }
  channel.post('report-saved');
});
channel.on('crash', () => {
  throw new Error('Intentional error of the example app');
});

app.on('pause', (lock) => {
  console.log('SELF-TEST EVENT pause');
  lock.release();
});
app.on('resume', () => console.log('SELF-TEST EVENT resume'));

channel.post('ready', process.version);
