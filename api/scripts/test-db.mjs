// Runs the API tests with a SQL Server of their own: starts a throwaway container, waits until it
// answers and removes it afterwards. Arguments are compiled test files (default: all).
import console from 'node:console';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const IMAGE = 'mcr.microsoft.com/mssql/server:2022-latest';
const START_TIMEOUT_MS = 120_000;
const password = `Test_${randomBytes(12).toString('hex')}!`;

const works = (command) => spawnSync(command, ['info'], { stdio: 'ignore' }).status === 0;
const engine = ['docker', 'podman'].find(works);
if (!engine) {
  console.error('Neither Docker nor Podman is usable for this user (`docker info` fails).');
  process.exit(1);
}

function run(...args) {
  const result = spawnSync(engine, args, { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`${engine} ${args[0]}: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

const query = [
  '/opt/mssql-tools18/bin/sqlcmd',
  '-C',
  '-S',
  'localhost',
  '-U',
  'sa',
  '-Q',
  'SELECT 1',
];

/** Whether the server answers; a container that has stopped never will. */
function ready(id) {
  if (run('inspect', '-f', '{{.State.Running}}', id) !== 'true') {
    throw new Error(`The SQL Server stopped:\n${run('logs', '--tail', '20', id)}`);
  }
  const args = ['exec', '-e', `SQLCMDPASSWORD=${password}`, id, ...query];
  return spawnSync(engine, args, { stdio: 'ignore' }).status === 0;
}

let id;
function remove() {
  if (id) spawnSync(engine, ['rm', '-f', '-v', id], { stdio: 'ignore' });
  id = undefined;
}
process.on('exit', remove);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1));

const env = ['-e', 'ACCEPT_EULA=Y', '-e', `MSSQL_SA_PASSWORD=${password}`];
console.log(`Starting SQL Server with ${engine} …`);
id = run('run', '-d', '-p', '127.0.0.1::1433', ...env, IMAGE);
const port = run('port', id, '1433/tcp').split('\n')[0].split(':').pop();

const deadline = Date.now() + START_TIMEOUT_MS;
while (!ready(id)) {
  if (Date.now() > deadline) throw new Error('The SQL Server did not answer in time.');
  await sleep(1000);
}

const all = () =>
  readdirSync('dist/test')
    .filter((file) => file.endsWith('.test.js'))
    .map((file) => `dist/test/${file}`);
const files = process.argv.slice(2);
const tests = spawnSync(process.execPath, ['--test', ...(files.length ? files : all())], {
  stdio: 'inherit',
  env: {
    ...process.env,
    TEST_SQL_SERVER: 'localhost',
    TEST_SQL_PORT: port,
    TEST_SQL_USER: 'sa',
    TEST_SQL_PASSWORD: password,
  },
});
process.exitCode = tests.status ?? 1;
