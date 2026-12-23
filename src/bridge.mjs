import { createInitialState, createStateConfig, evaluateTurn } from './state.mjs';
import { extractVoiceprintHint } from './identity.mjs';
import { cleanSpokenReply, isLikelyEcho } from './sanitizer.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function pickSummonGreeting(botName, speaker) {
  const spokenName = speaker?.spokenName;
  if (spokenName) return `${botName}来啦${spokenName}，亮灯就直接说`;
  return `${botName}来啦，亮灯就能直接跟我聊`;
}

export class XiaoAiBridge {
  constructor({ miClient, backendClient, speaker, auditLog = null, cfg = {}, log = console, sleepFn = sleep, nowFn = () => Date.now() }) {
    this.miClient = miClient;
    this.backendClient = backendClient;
    this.speaker = speaker;
    this.auditLog = auditLog;
    this.log = log;
    this.sleep = sleepFn;
    this.now = nowFn;
    const botName = String(cfg.botName || '小猫').trim() || '小猫';
    this.cfg = {
      botName,
      scope: 'group:YOUR_GROUP_ID',
      autoWakeUp: true,
      wakeUpDelayMs: 450,
      exitSpeakDelayMs: 350,
      pollIdleMs: 650,
      pollActiveMs: 350,
      maxTotalChars: 140,
      echoWindowMs: 6000,
      goodbyeText: `好哒，${botName}先回去歇着啦，有事再喊召唤${botName}`,
      voiceprintNicknameMap: {},
      speakers: undefined,
      ...cfg,
    };
    this.stateCfg = createStateConfig({
      botName: this.cfg.botName,
      speakers: this.cfg.speakers,
      idleTimeoutMs: this.cfg.idleTimeoutMs ?? 240_000,
    });
    this.replacements = (this.stateCfg.speakers || [])
      .filter((s) => s.displayName && s.spokenName)
      .map((s) => [s.displayName, s.spokenName]);
    this.state = createInitialState();
    this.watermarkTime = 0;
    this.seenIds = new Set();
    this.recentSpoken = [];
    this.stopped = false;
  }

  async initWatermark() {
    const records = await this.miClient.getConversations(2);
    const maxTime = records.reduce((m, r) => Math.max(m, Number(r?.time || 0)), 0);
    this.watermarkTime = Math.max(maxTime, this.now());
    for (const r of records) {
      if (r?.requestId) this.seenIds.add(r.requestId);
    }
    this.log.info?.(`[bridge] Watermark locked at ${this.watermarkTime} (skipping prior history)`);
  }

  #rememberSeen(rec) {
    if (rec?.time > this.watermarkTime) this.watermarkTime = rec.time;
    if (rec?.requestId) {
      this.seenIds.add(rec.requestId);
      if (this.seenIds.size > 200) {
        const first = this.seenIds.values().next().value;
        this.seenIds.delete(first);
      }
    }
  }

  #rememberSpoken(text) {
    const t = this.now();
    this.recentSpoken.push({ text, at: t });
    this.recentSpoken = this.recentSpoken.filter((x) => t - x.at <= this.cfg.echoWindowMs * 2);
  }

  async pollOnce() {
    const records = await this.miClient.getConversations(2);
    const fresh = records
      .filter((r) => r && Number(r.time) > this.watermarkTime && (!r.requestId || !this.seenIds.has(r.requestId)))
      .sort((a, b) => Number(a.time) - Number(b.time));

    for (const rec of fresh) {
      this.#rememberSeen(rec);
      await this.handleRecord(rec);
    }
  }

  async handleRecord(rec) {
    const query = String(rec?.query || '').trim();
    const now = this.now();
    if (!query) return;

    if (isLikelyEcho(query, this.recentSpoken, { now, windowMs: this.cfg.echoWindowMs })) {
      this.log.info?.(`[bridge] Dropped likely echo: ${query.slice(0, 24)}`);
      return;
    }

    const detectedSpeaker = extractVoiceprintHint(rec, this.cfg.voiceprintNicknameMap, this.stateCfg.speakers);
    const decision = evaluateTurn(this.state, { text: query, now, detectedSpeaker }, this.stateCfg);
    this.state = decision.nextState;

    if (decision.action === 'ignore') return;

    const startedAt = this.now();

    if (decision.action === 'exit') {
      if (this.cfg.exitSpeakDelayMs > 0) await this.sleep(this.cfg.exitSpeakDelayMs);
      const goodbye = this.cfg.goodbyeText;
      this.#rememberSpoken(goodbye);
      let ttsOk = await this.speaker.speak(goodbye);
      if (!ttsOk) {
        await this.sleep(300);
        ttsOk = await this.speaker.speak(goodbye);
      }
      this.auditLog?.record({
        requestId: rec.requestId,
        mode: 'exit',
        speaker: decision.speaker,
        query,
        reply: goodbye,
        backendMs: 0,
        latencyMs: this.now() - startedAt,
        ttsOk,
      });
      this.log.info?.(`[bridge] Exited continuous mode (query="${query}", ttsOk=${ttsOk})`);
      return;
    }

    if (decision.action === 'summon_enter') {
      const greeting = pickSummonGreeting(this.cfg.botName, decision.speaker);
      this.#rememberSpoken(greeting);
      const ttsOk = await this.speaker.speak(greeting);
      this.auditLog?.record({
        requestId: rec.requestId,
        mode: 'summon_enter',
        speaker: decision.speaker,
        query,
        reply: greeting,
        backendMs: 0,
        latencyMs: this.now() - startedAt,
        ttsOk,
      });
      if (this.cfg.autoWakeUp && !this.stopped) {
        await this.sleep(this.cfg.wakeUpDelayMs);
        const woke = await this.miClient.wakeUp();
        this.log.info?.(`[bridge] Entered continuous mode & wakeUp=${woke} (${decision.speaker?.role})`);
      }
      return;
    }

    const mode = decision.action === 'reply_and_wakeup' ? 'continuous' : 'single';
    // Parallelize native XiaoAi preemption with backend LLM call to minimize dead-air latency
    const abortPromise = this.miClient.abort({ silentPreempt: true }).catch(() => {});
    const chatPromise = this.backendClient.chat({
      scope: this.cfg.scope,
      channel: 'xiaoai',
      speaker: decision.speaker,
      text: query,
      mode,
      requestId: rec.requestId,
    });

    let reply = '';
    let backendMs = 0;
    try {
      const [res] = await Promise.all([chatPromise, abortPromise]);
      backendMs = this.now() - startedAt;
      reply = cleanSpokenReply(res?.reply || res?.rawReply || '', {
        maxTotalChars: this.cfg.maxTotalChars,
        replacements: this.replacements,
      });
    } catch (err) {
      await abortPromise;
      backendMs = this.now() - startedAt;
      this.log.error?.(`[bridge] Backend chat failed: ${err?.message}`);
      reply = '信号卡了一下，你再说一遍呀';
    }

    if (!reply) reply = '嗯，我在听呢';

    this.#rememberSpoken(reply);
    const ttsOk = await this.speaker.speak(reply);

    this.auditLog?.record({
      requestId: rec.requestId,
      mode,
      speaker: decision.speaker,
      query,
      reply,
      backendMs,
      latencyMs: this.now() - startedAt,
      ttsOk,
    });

    if (decision.action === 'reply_and_wakeup' && this.cfg.autoWakeUp && !this.stopped) {
      await this.sleep(this.cfg.wakeUpDelayMs);
      const woke = await this.miClient.wakeUp();
      this.log.info?.(`[bridge] Continuous wakeUp=${woke} (backend=${backendMs}ms)`);
    }
  }

  async runLoop() {
    await this.initWatermark();
    let backoffMs = 0;
    while (!this.stopped) {
      try {
        await this.pollOnce();
        backoffMs = 0;
      } catch (err) {
        backoffMs = Math.min(10_000, backoffMs ? backoffMs * 2 : 2000);
        this.log.error?.(`[bridge] Poll error (retry in ${backoffMs}ms): ${err?.message}`);
        await this.sleep(backoffMs);
        continue;
      }
      const interval = this.state.mode === 'ACTIVE' ? this.cfg.pollActiveMs : this.cfg.pollIdleMs;
      await this.sleep(interval);
    }
  }

  stop() {
    this.stopped = true;
  }
}
