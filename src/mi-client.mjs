import fs from 'node:fs';
import path from 'node:path';
import { getMiNA, getMiIOT } from 'mi-service-lite';

export class MiClient {
  constructor({
    credDir = './credentials',
    authFile = './credentials/mi-auth.json',
    ttsCommand = [5, 1],
    wakeUpCommand = [5, 3],
    pauseCommand = [3, 2],
    preemptText = '，',
    timeoutMs = 8000,
    log = console,
  } = {}) {
    this.credDir = path.resolve(credDir);
    this.authFile = path.resolve(authFile);
    this.ttsCommand = ttsCommand;
    this.wakeUpCommand = wakeUpCommand;
    this.pauseCommand = pauseCommand;
    this.preemptText = preemptText;
    this.timeoutMs = timeoutMs;
    this.log = log;
    this.miNA = null;
    this.miIOT = null;
  }

  #lockPerms() {
    for (const p of [this.authFile, path.join(this.credDir, '.mi.json')]) {
      try {
        if (fs.existsSync(p)) fs.chmodSync(p, 0o600);
      } catch {}
    }
  }

  async connect() {
    fs.mkdirSync(this.credDir, { recursive: true, mode: 0o700 });
    process.chdir(this.credDir);
    const auth = JSON.parse(fs.readFileSync(this.authFile, 'utf8'));
    const cfg = {
      userId: String(auth.userId),
      password: String(auth.password),
      did: auth.did || '小爱音箱Pro',
      timeout: this.timeoutMs,
    };
    this.miNA = await getMiNA(cfg);
    this.miIOT = await getMiIOT(cfg);
    this.#lockPerms();
    if (!this.miNA || !this.miIOT) {
      throw new Error('MiNA or MiIOT connection failed. Check credentials/.mi.json passToken or 2FA verification.');
    }
    this.log.info?.(`[mi] Connected ${this.miNA.account?.device?.name || cfg.did} (${this.miIOT.account?.device?.model || 'LX06'})`);
  }

  async getConversations(limit = 2) {
    const res = await this.miNA.getConversations({ limit });
    return Array.isArray(res?.records) ? res.records : [];
  }

  async getStatus() {
    return this.miNA.getStatus();
  }

  /** Fast single-call preemption: short punctuation TTS takes audio focus immediately */
  async abort({ silentPreempt = true } = {}) {
    if (silentPreempt && this.preemptText) {
      await this.miIOT.doAction(this.ttsCommand[0], this.ttsCommand[1], [this.preemptText]).catch(() => {});
      return;
    }
    await this.miIOT.doAction(this.pauseCommand[0], this.pauseCommand[1]).catch(() => {});
  }

  async playText(text) {
    try {
      const ok = await this.miIOT.doAction(this.ttsCommand[0], this.ttsCommand[1], [text]);
      if (ok) return true;
    } catch (err) {
      this.log.warn?.(`[mi] MIoT TTS error, falling back to MiNA play: ${err?.message}`);
    }
    return Boolean(await this.miNA.play({ tts: text }).catch(() => false));
  }

  async wakeUp() {
    return Boolean(await this.miIOT.doAction(this.wakeUpCommand[0], this.wakeUpCommand[1]).catch(() => false));
  }
}
