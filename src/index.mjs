#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { MiClient } from './mi-client.mjs';
import { BackendClient } from './backend-client.mjs';
import { NativeTtsSpeaker } from './speaker.mjs';
import { AuditLog } from './audit-log.mjs';
import { XiaoAiBridge } from './bridge.mjs';

const CONFIG_PATH = path.resolve(process.env.XIAOAI_BRIDGE_CONFIG || './config.json');

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) return {};
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

const log = {
  info: (m) => console.log(`${new Date().toISOString()} INFO  ${m}`),
  warn: (m) => console.warn(`${new Date().toISOString()} WARN  ${m}`),
  error: (m) => console.error(`${new Date().toISOString()} ERROR ${m}`),
};

async function main() {
  const cfg = loadConfig();
  const baseDir = path.dirname(CONFIG_PATH);

  const miClient = new MiClient({
    credDir: path.resolve(baseDir, cfg.credDir || './credentials'),
    authFile: path.resolve(baseDir, cfg.authFile || './credentials/mi-auth.json'),
    ttsCommand: cfg.ttsCommand || [5, 1],
    wakeUpCommand: cfg.wakeUpCommand || [5, 3],
    pauseCommand: cfg.pauseCommand || [3, 2],
    preemptText: cfg.preemptText ?? '，',
    log,
  });
  await miClient.connect();

  const backendClient = new BackendClient({
    url: cfg.backendUrl || 'http://127.0.0.1:8787/api/external-chat',
    tokenFile: path.resolve(baseDir, cfg.bridgeTokenFile || './credentials/bridge-token'),
    tokenHeader: cfg.tokenHeader || 'X-Bridge-Token',
    timeoutMs: cfg.backendTimeoutMs || 20_000,
  });

  const speaker = new NativeTtsSpeaker({
    miClient,
    maxChunkChars: cfg.maxChunkChars || 80,
  });

  const auditLog = new AuditLog(path.resolve(baseDir, cfg.auditLogPath || './logs/conversations.jsonl'));
  const bridge = new XiaoAiBridge({ miClient, backendClient, speaker, auditLog, cfg, log });

  const shutdown = (sig) => {
    log.info(`[main] Received ${sig}, shutting down gracefully`);
    bridge.stop();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  await bridge.runLoop();
}

main().catch((err) => {
  console.error(`${new Date().toISOString()} FATAL ${err?.message || err}`);
  process.exit(1);
});
