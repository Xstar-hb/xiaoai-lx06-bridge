#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { getMiNA, getMiIOT } from 'mi-service-lite';

const CRED_DIR = path.resolve(process.env.XIAOAI_CRED_DIR || './credentials');
const AUTH_FILE = path.join(CRED_DIR, 'mi-auth.json');
const MI_CACHE = path.join(CRED_DIR, '.mi.json');

fs.mkdirSync(CRED_DIR, { recursive: true, mode: 0o700 });
process.chdir(CRED_DIR);

function lockPerms() {
  for (const p of [AUTH_FILE, MI_CACHE]) {
    try {
      if (fs.existsSync(p)) fs.chmodSync(p, 0o600);
    } catch {}
  }
}

function parseArgs(argv) {
  const out = { tts: null, wakeup: false, limit: 5 };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--test-tts' && argv[i + 1]) out.tts = argv[++i];
    else if (argv[i] === '--test-wakeup') out.wakeup = true;
    else if (argv[i] === '--limit' && argv[i + 1]) out.limit = Number(argv[++i]) || 5;
  }
  return out;
}

async function main() {
  if (!fs.existsSync(AUTH_FILE)) {
    throw new Error(`Missing ${AUTH_FILE}. Create { "userId": "...", "password": "...", "did": "小爱音箱Pro" } with chmod 600.`);
  }
  const args = parseArgs(process.argv.slice(2));
  const auth = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8'));
  const cfg = {
    userId: String(auth.userId),
    password: String(auth.password),
    did: auth.did || undefined,
    timeout: 8000,
  };

  console.log('Connecting MiNA...');
  const miNA = await getMiNA(cfg);
  lockPerms();
  if (!miNA) {
    console.error('MiNA login failed. If securityStatus: 16 appeared, seed passToken in credentials/.mi.json.');
    process.exit(1);
  }

  const devices = await miNA.getDevices();
  const safeList = (Array.isArray(devices) ? devices : []).map((d) => ({
    name: d.name,
    alias: d.alias,
    hardware: d.hardware,
    presence: d.presence,
  }));
  console.log('=== MiNA Devices ===');
  console.log(JSON.stringify(safeList, null, 2));

  const targetName = auth.did || safeList.find((d) => d.hardware === 'LX06')?.name;
  if (targetName && !auth.did) cfg.did = targetName;

  const miNA2 = auth.did ? miNA : await getMiNA(cfg);
  const miIOT = await getMiIOT(cfg);
  lockPerms();

  if (miNA2?.account?.device) {
    const status = await miNA2.getStatus();
    console.log('=== Player Status ===');
    console.log(JSON.stringify(status, null, 2));

    const conv = await miNA2.getConversations({ limit: args.limit });
    console.log('=== Recent Conversations (Structure & Keys) ===');
    if (conv) {
      const recs = (conv.records || []).map((r) => ({
        keys: Object.keys(r),
        iso: new Date(r.time).toISOString(),
        requestId: r.requestId,
        query: r.query,
        answers: r.answers,
      }));
      console.log(JSON.stringify(recs, null, 2));
    }
  }

  if (miIOT?.account?.device) {
    const d = miIOT.account.device;
    console.log('=== Bound MiIOT Device ===');
    console.log(JSON.stringify({ name: d.name, model: d.model, isOnline: d.isOnline }, null, 2));

    if (args.tts) {
      console.log('Testing MIoT [5, 1] TTS:', await miIOT.doAction(5, 1, [args.tts]));
    }
    if (args.wakeup) {
      console.log('Testing MIoT [5, 3] WakeUp:', await miIOT.doAction(5, 3));
    }
  }
}

main().catch((err) => {
  console.error('Probe error:', err?.message || err);
  process.exit(1);
});
