import nodejs from 'nodejs-mobile-react-native-reborn';

import release from '../../node-release.json';

export type Result = { name: string; ok: boolean; detail: string };

const TIMEOUT = 60_000;

function next(event: string): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const subscription = nodejs.channel.once(event, (...args) => {
      clearTimeout(timer);
      resolve(args);
    });
    const timer = setTimeout(() => {
      subscription.remove();
      reject(new Error(`No "${event}" event arrived`));
    }, TIMEOUT);
  });
}

function expectEqual(actual: unknown, expected: unknown) {
  const print = (value: unknown) =>
    JSON.stringify(value, (_key, item) =>
      typeof item === 'bigint' ? `${item}n` : item
    );
  if (print(actual) !== print(expected)) {
    throw new Error(`Expected ${print(expected)}, but got ${print(actual)}`);
  }
}

async function echo(...args: unknown[]) {
  const reply = next('echo');
  nodejs.channel.post('echo', ...args);
  return await reply;
}

async function expectRejection(promise: Promise<unknown>): Promise<string> {
  let message: string | undefined;
  await promise.catch((error: Error) => {
    message = error.message;
  });
  if (message === undefined) {
    throw new Error('Expected an error');
  }
  return message;
}

type Checks = Record<string, () => Promise<unknown>>;

const startChecks: Checks = {
  'missing script is rejected': () =>
    expectRejection(nodejs.start('does-not-exist.js')),
  'start': async () => {
    const startedAt = Date.now();
    const ready = next('ready');
    await nodejs.start('main.js', {
      args: ['--flag', 'with space'],
      env: { EXAMPLE_VALUE: 'a=b ü' },
    });
    const versions = await ready;
    const duration = Date.now() - startedAt;
    expectEqual(versions, [`v${release.node}`, release.version]);
    expectEqual(nodejs.isRunning(), true);
    return `${duration} ms`;
  },
};

const checks: Checks = {
  'second start does nothing': () => nodejs.start('main.js'),
  'arguments and environment': async () => {
    const reply = next('start-info');
    nodejs.channel.post('start-info');
    expectEqual(await reply, [
      { args: ['--flag', 'with space'], env: 'a=b ü' },
    ]);
  },
  'Unicode': async () => {
    const text = 'héllo 你好 👩‍👩‍👧 \u0000 end';
    expectEqual(await echo(text), [text]);
  },
  'several arguments and BigInt': async () => {
    const args = [1, null, { list: [1n, 'x'], big: 2n ** 70n }];
    expectEqual(await echo(...args), args);
  },
  '5 MB message': async () => {
    const text = 'x'.repeat(5_000_000);
    const [reply] = await echo(text);
    expectEqual(reply.length, text.length);
  },
  '5000 messages in order': async () => {
    const count = 5000;
    const startedAt = Date.now();
    await new Promise<void>((resolve, reject) => {
      let expected = 0;
      const subscription = nodejs.channel.on('echo', (value) => {
        if (value !== expected) {
          subscription.remove();
          reject(new Error(`Expected ${expected}, but got ${value}`));
        } else if (++expected === count) {
          subscription.remove();
          resolve();
        }
      });
      for (let i = 0; i < count; i++) {
        nodejs.channel.post('echo', i);
      }
    });
    return `${Date.now() - startedAt} ms`;
  },
};

async function check(name: string, run: () => Promise<unknown>) {
  try {
    const detail = await run();
    return { name, ok: true, detail: String(detail ?? '') };
  } catch (error) {
    return { name, ok: false, detail: String(error) };
  }
}

async function checkExit() {
  const code = await new Promise<number>((resolve) => {
    nodejs.addExitListener(resolve);
    nodejs.channel.post('crash');
  });
  expectEqual(code, 1);
  expectEqual(nodejs.isRunning(), false);
  await expectRejection(nodejs.start('main.js'));
}

export async function runSelfTest(onResult: (result: Result) => void) {
  const report: Result[] = [];
  const add = (result: Result) => {
    report.push(result);
    // Read by tools/self-test.js.
    const { name, ok, detail } = result;
    console.log(`SELF-TEST ${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
    onResult(result);
  };

  // Node.js is still running when JavaScript was reloaded during development.
  const pending = nodejs.isRunning() ? checks : { ...startChecks, ...checks };
  for (const [name, run] of Object.entries(pending)) {
    add(await check(name, run));
  }
  const fromWorker = next('from-worker');
  const nodeChecks = next('checks');
  nodejs.channel.post('run-checks');
  const [nodeResults] = await nodeChecks;
  nodeResults.forEach(add);
  add(
    await check('message from a worker', async () =>
      expectEqual(await fromWorker, ['hello'])
    )
  );

  const saved = next('report-saved');
  nodejs.channel.post('report', report);
  await saved;

  // Left out during development, because Node.js cannot be started again after it.
  if (!__DEV__) {
    add(await check('error in Node.js does not end the app', checkExit));
  }
  const failures = report.filter(({ ok }) => !ok).length;
  console.log(
    `SELF-TEST DONE ${report.length - failures} passed, ${failures} failed`
  );
}
