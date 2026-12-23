import { DEFAULT_SPEAKERS, resolveCommandSpeaker, fallbackSpeaker } from './identity.mjs';

export function createInitialState() {
  return { mode: 'IDLE', speaker: null, lastActiveAt: 0 };
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function createStateConfig(overrides = {}) {
  const botName = String(overrides.botName || '小猫').trim() || '小猫';
  const botEsc = escapeRe(botName);
  const speakers = overrides.speakers || DEFAULT_SPEAKERS;
  const aliasList = speakers.flatMap((s) => s.aliases || []).filter(Boolean).map(escapeRe);
  const aliasAlt = aliasList.length ? aliasList.join('|') : '主人|妈咪';

  return {
    botName,
    speakers,
    idleTimeoutMs: 240_000,
    exitMaxChars: 14,
    // Strictly require explicit summon phrases so casual mentions of botName (e.g. pet feeder) never false-trigger
    summonRe: new RegExp(`召唤${botEsc}|(?:${aliasAlt}).{0,2}(?:召唤|找)${botEsc}`),
    pureSummonRe: new RegExp(
      `^(?:小爱同学[，, ]*)?(?:召唤${botEsc}|(?:${aliasAlt}).{0,2}(?:召唤|找)${botEsc})(?:[，, ]*(?:我是(?:${aliasAlt})))?[吧啊呀呢吗?？!！。.]*$`
    ),
    exitRe: new RegExp(
      `(?:^退出[吧啦了啊呀]?$|退下|拜拜|再见|退出${botEsc}|${botEsc}(?:退下|退出|拜拜|再见|回去|休息)|回去吧|回去睡觉|不聊了|休息吧|闭嘴|结束对话|退出连续|^没事了[吧啦了啊呀]?$)`
    ),
    explicitIdleExitRe: new RegExp(`(?:${botEsc}.{0,2}(?:退下|退出|拜拜|再见|回去|休息)|(?:退出|退下)${botEsc})`),
    smartHomeGuardRe: /(?:打开|关闭|关掉|开启|调高|调低|调成|设置).{0,12}(?:灯|台灯|挂灯|空调|窗帘|电视|风扇|扫地机|加湿器|净化器|喂食器|插座|电热毯)|把.{0,12}(?:灯|台灯|挂灯|空调|窗帘|电视|风扇|扫地机|加湿器|净化器|喂食器|插座|电热毯).{0,6}(?:打开|关了|关掉|关闭|开启|调高|调低|调成)|(?:喂食器|出[一\d]?份猫粮|喂猫粮|喂一份猫粮)|(?:定|设)一个.{0,10}(?:闹钟|倒计时)|找一下我手机/,
    ...overrides,
  };
}

export function evaluateTurn(state, { text, now = Date.now(), detectedSpeaker = null }, cfg = createStateConfig()) {
  const clean = String(text ?? '').trim();
  if (!clean) return { nextState: state, action: 'ignore', speaker: null };

  const expired = state.mode === 'ACTIVE' && (now - state.lastActiveAt > cfg.idleTimeoutMs);
  const current = expired ? createInitialState() : state;
  const cmdSpeaker = resolveCommandSpeaker(clean, cfg.speakers);

  if (current.mode === 'ACTIVE') {
    if (cfg.exitRe.test(clean) && [...clean].length <= cfg.exitMaxChars) {
      return {
        nextState: createInitialState(),
        action: 'exit',
        speaker: current.speaker || fallbackSpeaker(),
      };
    }
    if (cfg.smartHomeGuardRe.test(clean) && !cfg.summonRe.test(clean)) {
      return {
        nextState: { ...current, lastActiveAt: now },
        action: 'ignore',
        speaker: current.speaker,
      };
    }
    const speaker = detectedSpeaker || cmdSpeaker || current.speaker || fallbackSpeaker();
    if (cfg.pureSummonRe.test(clean)) {
      return {
        nextState: { mode: 'ACTIVE', speaker, lastActiveAt: now },
        action: 'summon_enter',
        speaker,
      };
    }
    return {
      nextState: { mode: 'ACTIVE', speaker, lastActiveAt: now },
      action: 'reply_and_wakeup',
      speaker,
    };
  }

  if (cfg.summonRe.test(clean)) {
    const speaker = detectedSpeaker || cmdSpeaker || fallbackSpeaker();
    const isPure = cfg.pureSummonRe.test(clean);
    return {
      nextState: { mode: 'ACTIVE', speaker, lastActiveAt: now },
      action: isPure ? 'summon_enter' : 'reply_and_wakeup',
      speaker,
    };
  }

  if (cfg.explicitIdleExitRe?.test(clean) && [...clean].length <= cfg.exitMaxChars) {
    return {
      nextState: createInitialState(),
      action: 'exit',
      speaker: detectedSpeaker || cmdSpeaker || fallbackSpeaker(),
    };
  }

  return { nextState: current, action: 'ignore', speaker: null };
}
