// Túnel HTTPS para probar la web QR desde el móvil (quick tunnel de Cloudflare con `cloudflared`,
// sin Docker: lo descarga `pnpm poc:infra` en .tools la primera vez).
// Uso:
//   pnpm poc:tunnel         arranca el túnel (o reutiliza el que ya hay) y apunta los QR a su URL
//   pnpm poc:tunnel --stop  para el túnel y vuelve a http://localhost:3000
// Los QR guardados no llevan la URL base y la API la relee de .env.local: no hace falta reiniciar `pnpm dev`.
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { arch, platform } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = join(root, '.env.local');
const RUN = join(root, '.data', 'run');
const LOGS = join(root, '.data', 'logs');
const pidFile = join(RUN, 'tunnel.pid');
const logFile = join(LOGS, 'tunnel.log');
const LOCAL_URL = 'http://localhost:3000';
const CLOUDFLARED_VERSION = '2026.9.3';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setWebQrBaseUrl(url) {
  let env;
  try {
    env = readFileSync(envFile, 'utf8');
  } catch {
    console.error('Falta .env.local: ejecuta antes `pnpm poc:keys`.');
    process.exit(1);
  }
  const line = `WEB_QR_BASE_URL=${url}`;
  env = /^WEB_QR_BASE_URL=.*$/m.test(env)
    ? env.replace(/^WEB_QR_BASE_URL=.*$/m, line)
    : `${env.trimEnd()}\n${line}\n`;
  writeFileSync(envFile, env, { mode: 0o600 });
}

function runningPid() {
  if (!existsSync(pidFile)) return null;
  const pid = Number(readFileSync(pidFile, 'utf8'));
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

/** cloudflared del PATH o descargado en .tools (Linux; en macOS: brew install cloudflared). */
async function cloudflared() {
  const local = join(root, '.tools', 'cloudflared');
  if (existsSync(local)) return local;
  const inPath = spawnSync('sh', ['-c', 'command -v cloudflared'], { encoding: 'utf8' });
  if (inPath.status === 0) return inPath.stdout.trim();
  const cpu = { x64: 'amd64', arm64: 'arm64' }[arch()];
  if (platform() !== 'linux' || !cpu) {
    console.error('Falta cloudflared. En macOS: brew install cloudflared');
    process.exit(1);
  }
  const url = `https://github.com/cloudflare/cloudflared/releases/download/${CLOUDFLARED_VERSION}/cloudflared-linux-${cpu}`;
  console.log(`  Descargando ${url}`);
  mkdirSync(dirname(local), { recursive: true });
  const res = await fetch(url);
  if (!res.ok || !res.body) {
    console.error(`No se pudo descargar cloudflared (${res.status}).`);
    process.exit(1);
  }
  await pipeline(Readable.fromWeb(res.body), createWriteStream(`${local}.part`));
  renameSync(`${local}.part`, local);
  chmodSync(local, 0o755);
  return local;
}

if (process.argv.includes('--stop')) {
  const pid = runningPid();
  if (pid) process.kill(pid, 'SIGTERM');
  rmSync(pidFile, { force: true });
  setWebQrBaseUrl(LOCAL_URL);
  console.log(
    `Túnel parado. WEB_QR_BASE_URL=${LOCAL_URL}. La API y el panel lo aplican en unos segundos.`,
  );
  process.exit(0);
}

const lastUrl = () =>
  existsSync(logFile)
    ? [...readFileSync(logFile, 'utf8').matchAll(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/g)].at(
        -1,
      )?.[0]
    : undefined;

let url = runningPid() ? lastUrl() : undefined;
if (!url) {
  // Cada arranque publica una URL nueva: el log empieza vacío para no leer una anterior.
  for (const d of [RUN, LOGS]) mkdirSync(d, { recursive: true });
  rmSync(logFile, { force: true });
  const out = openSync(logFile, 'a');
  const child = spawn(await cloudflared(), ['tunnel', '--no-autoupdate', '--url', LOCAL_URL], {
    detached: true,
    stdio: ['ignore', out, out],
  });
  child.unref();
  writeFileSync(pidFile, String(child.pid));
  for (let i = 0; i < 60 && !url; i++) {
    url = lastUrl();
    if (!url) await sleep(1000);
  }
}
if (!url) {
  console.error(`El túnel no ha publicado su URL en 60 s. Revisa ${logFile}`);
  process.exit(1);
}

setWebQrBaseUrl(url);

// La URL tarda unos segundos en resolverse en DNS. Se comprueba que responde de verdad.
let reachable = false;
for (let i = 0; i < 30 && !reachable; i++) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    reachable = res.status < 500;
  } catch {
    await sleep(1000);
  }
}
if (!reachable) {
  console.warn(`  Aviso: ${url} aún no responde. ¿Está arrancado \`pnpm dev\` (web QR en :3000)?`);
}
console.log(`
  Túnel activo: ${url}
  WEB_QR_BASE_URL actualizado en .env.local.
  Los QR del panel usan esta URL en unos segundos (no hace falta reiniciar \`pnpm dev\`).
  Aviso: cualquiera con la URL puede abrir la web QR mientras el túnel esté activo.
`);
