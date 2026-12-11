// Infraestructura local de la PoC sin Docker (ARCHITECTURE §16.1): PostgreSQL + PostGIS, Redis,
// Mailpit, ElasticMQ (SQS, ADR-026), el gateway nginx (ADR-030) y, opcional, Jaeger (ADR-027).
// Todo corre como procesos del usuario, con los datos en ./.data y las herramientas descargadas en
// ./.tools. La dockerización y Kubernetes llegan al final del proyecto (MIGRACION §4).
//
// Uso:
//   pnpm poc:infra install                 instala lo que falte (apt en Debian/Ubuntu/WSL)
//   pnpm poc:infra start [--observability] arranca lo que no esté en marcha (Jaeger con el flag)
//   pnpm poc:infra stop                    lo para todo
//   pnpm poc:infra status                  muestra qué está en marcha
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { connect } from 'node:net';
import { arch, platform } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(root, '.data');
const RUN = join(DATA, 'run');
const LOGS = join(DATA, 'logs');
const TOOLS = join(root, '.tools');

/** Versiones fijadas de lo que se descarga (las mismas imágenes que usaba docker compose). */
const VERSIONS = {
  mailpit: '1.27.0',
  elasticmq: '1.6.14',
  cloudflared: '2026.9.3',
  jaeger: '2.11.0',
};
const MIN_POSTGRES = 16;
const MIN_JAVA = 17;

const PORTS = {
  smtp: 1025,
  mailpit: 8025,
  sqs: 9324,
  sqsStats: 9325,
  gateway: 4000,
  otlp: 4318,
  jaeger: 16686,
};

// --- configuración ---------------------------------------------------------------------------

/** Lee una variable de .env.local (o de .env.example si aún no existe). */
function envVar(name) {
  for (const file of ['.env.local', '.env.example']) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    const value = new RegExp(`^${name}=(.*)$`, 'm').exec(readFileSync(path, 'utf8'))?.[1]?.trim();
    if (value) return value;
  }
  return undefined;
}

const db = new URL(
  envVar('DATABASE_URL') ?? 'postgres://comercechat:comercechat@localhost:5432/comercechat',
);
const redis = new URL(envVar('REDIS_URL') ?? 'redis://localhost:6379');
const pgPort = Number(db.port || 5432);
const redisPort = Number(redis.port || 6379);
const apiPort = Number(envVar('API_PORT') ?? 4100);

// --- utilidades ------------------------------------------------------------------------------

const log = (msg) => console.log(`  ${msg}`);
const fail = (msg) => {
  console.error(`\n  ${msg}\n`);
  process.exit(1);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const which = (bin) => {
  const r = spawnSync('sh', ['-c', `command -v ${bin}`], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', ...opts });

const portOpen = (port) =>
  new Promise((resolve) => {
    const s = connect({ port, host: '127.0.0.1' });
    s.once('connect', () => (s.destroy(), resolve(true)));
    s.once('error', () => resolve(false));
  });

async function waitPort(port, name, seconds = 30) {
  for (let i = 0; i < seconds * 4; i++) {
    if (await portOpen(port)) return;
    await sleep(250);
  }
  fail(`${name} no responde en el puerto ${port}. Revisa ${LOGS}.`);
}

const pidFile = (name) => join(RUN, `${name}.pid`);
function alive(name) {
  if (!existsSync(pidFile(name))) return false;
  const pid = Number(readFileSync(pidFile(name), 'utf8'));
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    return false;
  }
}

/** Arranca un proceso en segundo plano, con su log y su fichero pid. */
function daemon(name, cmd, args, opts = {}) {
  const out = openSync(join(LOGS, `${name}.log`), 'a');
  const child = spawn(cmd, args, { detached: true, stdio: ['ignore', out, out], ...opts });
  child.unref();
  writeFileSync(pidFile(name), String(child.pid));
}

async function stopPid(name) {
  const pid = alive(name);
  if (!pid) return false;
  process.kill(pid, 'SIGTERM');
  for (let i = 0; i < 40 && alive(name); i++) await sleep(250);
  if (alive(name)) process.kill(pid, 'SIGKILL');
  rmSync(pidFile(name), { force: true });
  return true;
}

const os = platform();
const cpu = { x64: 'amd64', arm64: 'arm64' }[arch()];

async function download(url, dest) {
  mkdirSync(dirname(dest), { recursive: true });
  log(`Descargando ${url}`);
  const res = await fetch(url);
  if (!res.ok || !res.body) fail(`No se pudo descargar ${url} (${res.status}).`);
  const tmp = `${dest}.part`;
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
  renameSync(tmp, dest);
}

/** Herramienta del PATH o, en Linux, descargada en .tools (macOS: `brew install <nombre>`). */
async function tool(name) {
  const local = join(TOOLS, name);
  if (existsSync(local)) return local;
  const inPath = which(name);
  if (inPath) return inPath;
  if (os !== 'linux' || !cpu) fail(`Falta ${name}. En macOS: brew install ${name}.`);
  const v = VERSIONS[name];
  if (name === 'mailpit' || name === 'jaeger') {
    const tgz = join(TOOLS, `${name}.tar.gz`);
    const url =
      name === 'mailpit'
        ? `https://github.com/axllent/mailpit/releases/download/v${v}/mailpit-linux-${cpu}.tar.gz`
        : // Jaeger 2.x se publica en las releases v1.x del repositorio (2.11.0 está en v1.74.0).
          `https://github.com/jaegertracing/jaeger/releases/download/v1.74.0/jaeger-${v}-linux-${cpu}.tar.gz`;
    await download(url, tgz);
    const dir = join(TOOLS, `${name}-x`);
    mkdirSync(dir, { recursive: true });
    run('tar', ['-xzf', tgz, '-C', dir]);
    const found = run('find', [dir, '-type', 'f', '-name', name]).trim().split('\n')[0];
    if (!found) fail(`No encuentro el binario ${name} en ${tgz}.`);
    renameSync(found, local);
    rmSync(dir, { recursive: true, force: true });
    rmSync(tgz, { force: true });
  } else if (name === 'cloudflared') {
    await download(
      `https://github.com/cloudflare/cloudflared/releases/download/${v}/cloudflared-linux-${cpu}`,
      local,
    );
  } else {
    fail(`No sé descargar ${name}.`);
  }
  chmodSync(local, 0o755);
  return local;
}

async function elasticmqJar() {
  const jar = join(TOOLS, `elasticmq-server-${VERSIONS.elasticmq}.jar`);
  if (!existsSync(jar)) {
    await download(
      `https://s3-eu-west-1.amazonaws.com/softwaremill-public/elasticmq-server-${VERSIONS.elasticmq}.jar`,
      jar,
    );
  }
  return jar;
}

/** Directorio de binarios de PostgreSQL (initdb, pg_ctl) con versión ≥ MIN_POSTGRES. */
function postgresBin() {
  const candidates = [];
  const fromPath = which('pg_ctl');
  if (fromPath) candidates.push(dirname(fromPath));
  if (existsSync('/usr/lib/postgresql')) {
    for (const v of readdirSync('/usr/lib/postgresql').sort((a, b) => Number(b) - Number(a))) {
      candidates.push(`/usr/lib/postgresql/${v}/bin`);
    }
  }
  for (const bin of candidates) {
    if (!existsSync(join(bin, 'pg_ctl')) || !existsSync(join(bin, 'initdb'))) continue;
    const major = Number(/(\d+)/.exec(run(join(bin, 'pg_ctl'), ['--version']))?.[1]);
    if (major >= MIN_POSTGRES) return { bin, major };
  }
  return null;
}

function hasPostgis(pg) {
  const share = run(join(pg.bin, 'pg_config'), ['--sharedir']).trim();
  return existsSync(join(share, 'extension', 'postgis.control'));
}

function javaMajor() {
  if (!which('java')) return 0;
  const r = spawnSync('java', ['-version'], { encoding: 'utf8' });
  return Number(/version "(\d+)/.exec(r.stderr)?.[1] ?? 0);
}

// --- install ---------------------------------------------------------------------------------

async function install() {
  console.log('\n  Instalando la infraestructura local de la PoC\n');
  const missing = [];
  const pg = postgresBin();
  if (!pg) missing.push('postgresql');
  if (!pg || !hasPostgis(pg)) missing.push('postgis');
  if (!which('redis-server')) missing.push('redis-server');
  if (!which('nginx') && !existsSync('/usr/sbin/nginx')) missing.push('nginx');
  if (javaMajor() < MIN_JAVA) missing.push('default-jre-headless');

  if (missing.length) {
    if (!which('apt-get')) {
      fail(
        `Faltan: ${missing.join(', ')}. Sin apt, instálalos a mano (macOS: brew install ` +
          `postgresql@17 postgis redis nginx openjdk mailpit) y vuelve a ejecutar este comando.`,
      );
    }
    const sudo = process.getuid?.() === 0 ? [] : ['sudo'];
    const before = new Set(missing);
    // Sin índice actualizado, apt puede pedir versiones que ya no están en los servidores.
    log('apt-get update');
    run(sudo[0] ?? 'apt-get', [...(sudo.length ? ['apt-get'] : []), 'update'], {
      stdio: 'inherit',
    });
    log(`apt-get install ${missing.join(' ')}`);
    run(sudo[0] ?? 'apt-get', [...(sudo.length ? ['apt-get'] : []), 'install', '-y', ...missing], {
      stdio: 'inherit',
    });
    // apt arranca los servicios del sistema y ocuparían los puertos: la PoC usa los suyos.
    for (const svc of ['postgresql', 'redis-server', 'nginx']) {
      if (!before.has(svc === 'postgresql' ? 'postgresql' : svc)) continue;
      const args = existsSync('/run/systemd/system')
        ? ['systemctl', 'disable', '--now', svc]
        : ['service', svc, 'stop'];
      spawnSync(sudo[0] ?? args[0], sudo.length ? args : args.slice(1), { stdio: 'inherit' });
      log(
        `Servicio del sistema ${svc} parado: la PoC arranca el suyo con \`pnpm poc:infra start\`.`,
      );
    }
  }
  if (javaMajor() < MIN_JAVA) fail(`ElasticMQ necesita Java ${MIN_JAVA} o superior.`);

  await tool('mailpit');
  await elasticmqJar();
  const now = postgresBin();
  log(`PostgreSQL ${now.major} (${now.bin}) con PostGIS · Redis · nginx · Java ${javaMajor()}`);
  log(`Mailpit ${VERSIONS.mailpit} y ElasticMQ ${VERSIONS.elasticmq} en .tools/`);
  console.log('\n  Listo. Siguiente paso: pnpm poc:up\n');
}

// --- start -----------------------------------------------------------------------------------

async function startPostgres() {
  const pg = postgresBin();
  if (!pg) fail(`Falta PostgreSQL ${MIN_POSTGRES}+ (ejecuta pnpm poc:infra install).`);
  if (!hasPostgis(pg))
    fail('Falta PostGIS para esa versión de PostgreSQL (pnpm poc:infra install).');
  const dataDir = join(DATA, 'postgres');
  if (!existsSync(join(dataDir, 'PG_VERSION'))) {
    log(`Creando la base de datos local en ${dataDir}`);
    mkdirSync(dataDir, { recursive: true });
    const pw = join(RUN, 'pgpass.tmp');
    writeFileSync(pw, decodeURIComponent(db.password), { mode: 0o600 });
    try {
      run(join(pg.bin, 'initdb'), [
        '-D',
        dataDir,
        '-U',
        decodeURIComponent(db.username),
        `--pwfile=${pw}`,
        '--auth=scram-sha-256',
        '--encoding=UTF8',
        '--locale=C.UTF-8',
      ]);
    } finally {
      rmSync(pw, { force: true });
    }
  }
  const pid = join(dataDir, 'postmaster.pid');
  const running =
    existsSync(pid) && spawnSync(join(pg.bin, 'pg_ctl'), ['status', '-D', dataDir]).status === 0;
  if (!running) {
    if (await portOpen(pgPort))
      fail(`El puerto ${pgPort} está ocupado por otro PostgreSQL. Páralo o cambia DATABASE_URL.`);
    run(join(pg.bin, 'pg_ctl'), [
      'start',
      '-D',
      dataDir,
      '-l',
      join(LOGS, 'postgres.log'),
      '-w',
      // Solo en la máquina local, como hacía docker compose (127.0.0.1:5432).
      '-o',
      `-p ${pgPort} -k ${RUN} -c listen_addresses=127.0.0.1`,
    ]);
  }
  // La base de datos de la app (PostGIS lo instala la primera migración).
  const env = { ...process.env, PGPASSWORD: decodeURIComponent(db.password) };
  const dbName = db.pathname.slice(1);
  const exists = spawnSync(
    'psql',
    [
      '-h',
      '127.0.0.1',
      '-p',
      String(pgPort),
      '-U',
      db.username,
      '-d',
      'postgres',
      '-tAc',
      `select 1 from pg_database where datname='${dbName}'`,
    ],
    { env, encoding: 'utf8' },
  );
  if (exists.stdout.trim() !== '1') {
    run(
      'psql',
      [
        '-h',
        '127.0.0.1',
        '-p',
        String(pgPort),
        '-U',
        db.username,
        '-d',
        'postgres',
        '-c',
        `create database "${dbName}"`,
      ],
      { env },
    );
  }
  log(`PostgreSQL ${pg.major} + PostGIS   127.0.0.1:${pgPort}`);
}

async function startRedis() {
  if (!(await portOpen(redisPort))) {
    mkdirSync(join(DATA, 'redis'), { recursive: true });
    run('redis-server', [
      '--port',
      String(redisPort),
      '--bind',
      '127.0.0.1',
      '--dir',
      join(DATA, 'redis'),
      '--daemonize',
      'yes',
      '--pidfile',
      pidFile('redis'),
      '--logfile',
      join(LOGS, 'redis.log'),
      // Datos de desarrollo: sin persistencia, como el contenedor de docker compose.
      '--save',
      '',
      '--appendonly',
      'no',
    ]);
    await waitPort(redisPort, 'Redis');
  }
  log(`Redis                     127.0.0.1:${redisPort}`);
}

async function startMailpit() {
  if (!alive('mailpit') && !(await portOpen(PORTS.mailpit))) {
    daemon('mailpit', await tool('mailpit'), [
      '--smtp',
      `127.0.0.1:${PORTS.smtp}`,
      '--listen',
      `127.0.0.1:${PORTS.mailpit}`,
    ]);
    await waitPort(PORTS.mailpit, 'Mailpit');
  }
  log(`Mailpit                   http://localhost:${PORTS.mailpit} (SMTP :${PORTS.smtp})`);
}

async function startElasticmq() {
  if (!alive('elasticmq') && !(await portOpen(PORTS.sqs))) {
    if (javaMajor() < MIN_JAVA)
      fail(`ElasticMQ necesita Java ${MIN_JAVA}+ (pnpm poc:infra install).`);
    const conf = join(DATA, 'elasticmq.conf');
    // En memoria: las colas las crea la API al arrancar (SQS_CREATE_QUEUES=on, ADR-026).
    writeFileSync(
      conf,
      `include classpath("application.conf")
node-address { protocol = http, host = localhost, port = ${PORTS.sqs}, context-path = "" }
rest-sqs { enabled = true, bind-port = ${PORTS.sqs}, bind-hostname = "127.0.0.1", sqs-limits = strict }
rest-stats { enabled = true, bind-port = ${PORTS.sqsStats}, bind-hostname = "127.0.0.1" }
`,
    );
    daemon('elasticmq', 'java', [`-Dconfig.file=${conf}`, '-jar', await elasticmqJar()]);
    await waitPort(PORTS.sqs, 'ElasticMQ', 60);
  }
  log(`ElasticMQ (SQS)           http://localhost:${PORTS.sqs} (consola :${PORTS.sqsStats})`);
}

/** Gateway nginx (ADR-030): la misma plantilla de rutas que se usará en Kubernetes. */
async function startGateway() {
  const nginx = which('nginx') ?? (existsSync('/usr/sbin/nginx') ? '/usr/sbin/nginx' : null);
  if (!nginx) fail('Falta nginx (pnpm poc:infra install).');
  const dir = join(DATA, 'gateway');
  for (const sub of ['', 'temp']) mkdirSync(join(dir, sub), { recursive: true });
  const api = `http://127.0.0.1:${apiPort}`;
  const vars = {
    GATEWAY_LISTEN: `127.0.0.1:${PORTS.gateway}`,
    API_URL: api,
    IDENTITY_URL: 'http://127.0.0.1:4101',
    MERCHANT_VENUES_URL: 'http://127.0.0.1:4102',
    TABLE_PAYMENTS_URL: api,
    LOYALTY_URL: 'http://127.0.0.1:4104',
    REALTIME_URL: 'http://127.0.0.1:4105',
    AUDIT_URL: 'http://127.0.0.1:4106',
    ANALYTICS_URL: 'http://127.0.0.1:4107',
    FAKE_PSP_URL: 'http://127.0.0.1:4108',
    FAKE_POS_URL: 'http://127.0.0.1:4109',
  };
  const template = readFileSync(join(root, 'deploy/gateway/default.conf.template'), 'utf8');
  // Las líneas de comentario se dejan tal cual: explican la plantilla y citan ${VARIABLE}.
  const routes = template
    .split('\n')
    .map((line) =>
      line.trimStart().startsWith('#')
        ? line
        : line.replace(/\$\{([A-Z_]+)\}/g, (m, k) => {
            if (!(k in vars))
              fail(`La plantilla del gateway usa \${${k}}, que poc-infra no define.`);
            return vars[k];
          }),
    )
    .join('\n');
  writeFileSync(join(dir, 'routes.conf'), routes);
  writeFileSync(
    join(dir, 'nginx.conf'),
    `# Generado por scripts/poc-infra.mjs a partir de deploy/gateway/default.conf.template.
worker_processes 1;
pid ${pidFile('gateway')};
error_log ${join(LOGS, 'gateway-error.log')} warn;
events { worker_connections 1024; }
http {
  access_log ${join(LOGS, 'gateway-access.log')};
  client_body_temp_path ${join(dir, 'temp/body')};
  proxy_temp_path ${join(dir, 'temp/proxy')};
  fastcgi_temp_path ${join(dir, 'temp/fastcgi')};
  uwsgi_temp_path ${join(dir, 'temp/uwsgi')};
  scgi_temp_path ${join(dir, 'temp/scgi')};
  include ${join(dir, 'routes.conf')};
}
`,
  );
  const args = ['-p', dir, '-c', join(dir, 'nginx.conf'), '-e', join(LOGS, 'gateway-error.log')];
  if (alive('gateway')) {
    run(nginx, [...args, '-s', 'reload']); // relee la plantilla si ha cambiado
  } else {
    if (await portOpen(PORTS.gateway))
      fail(`El puerto ${PORTS.gateway} está ocupado: el gateway no puede arrancar.`);
    run(nginx, args);
    await waitPort(PORTS.gateway, 'El gateway');
  }
  log(
    `Gateway nginx             http://localhost:${PORTS.gateway} → API :${apiPort}, servicios :4101, :4102 y :4105-:4109`,
  );
}

async function startJaeger() {
  if (!alive('jaeger') && !(await portOpen(PORTS.jaeger))) {
    daemon('jaeger', await tool('jaeger'), []);
    await waitPort(PORTS.jaeger, 'Jaeger', 60);
  }
  log(
    `Jaeger (trazas)           http://localhost:${PORTS.jaeger} (OTLP :${PORTS.otlp}, con TELEMETRY=on)`,
  );
}

async function start() {
  for (const d of [DATA, RUN, LOGS]) mkdirSync(d, { recursive: true });
  console.log('\n  Infraestructura local de la PoC\n');
  await startPostgres();
  await startRedis();
  await startMailpit();
  await startElasticmq();
  await startGateway();
  if (process.argv.includes('--observability')) await startJaeger();
  console.log(`\n  Logs en ${LOGS}. Para pararlo todo: pnpm poc:infra stop\n`);
}

// --- stop / status ---------------------------------------------------------------------------

async function stop() {
  const pg = postgresBin();
  const dataDir = join(DATA, 'postgres');
  if (pg && existsSync(join(dataDir, 'postmaster.pid'))) {
    spawnSync(join(pg.bin, 'pg_ctl'), ['stop', '-D', dataDir, '-m', 'fast'], { stdio: 'ignore' });
    log('PostgreSQL parado');
  }
  if (alive('redis')) {
    spawnSync('redis-cli', ['-p', String(redisPort), 'shutdown', 'nosave'], { stdio: 'ignore' });
    for (let i = 0; i < 20 && alive('redis'); i++) await sleep(250);
    log('Redis parado');
  }
  for (const name of ['gateway', 'mailpit', 'elasticmq', 'jaeger', 'tunnel']) {
    if (await stopPid(name)) log(`${name} parado`);
  }
}

async function status() {
  const rows = [
    ['PostgreSQL', pgPort],
    ['Redis', redisPort],
    ['Mailpit', PORTS.mailpit],
    ['ElasticMQ', PORTS.sqs],
    ['Gateway', PORTS.gateway],
    ['Jaeger', PORTS.jaeger],
  ];
  for (const [name, port] of rows) {
    log(
      `${name.padEnd(11)} :${String(port).padEnd(6)} ${(await portOpen(port)) ? 'en marcha' : '—'}`,
    );
  }
}

const cmd = process.argv[2];
if (cmd === 'install') await install();
else if (cmd === 'start') await start();
else if (cmd === 'stop') await stop();
else if (cmd === 'status') await status();
else fail('Uso: pnpm poc:infra install | start [--observability] | stop | status');
