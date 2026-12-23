/**
 * Reference loopback adapter pattern for attaching XiaoAi voice turns
 * to an existing AI companion / IM bot (e.g. dsh-qq) with:
 * - Constant-time local bridge token auth (127.0.0.1 only)
 * - Per-scope serialization lock to avoid concurrent history races
 * - Silent shared-memory writes (no spam posted into group chats)
 * - Transient spoken-style prompt hint (without mutating persisted persona)
 */
import crypto from 'node:crypto';

const scopeLocks = new Map();

export function verifyBridgeToken(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function serializeScope(scope, fn) {
  const prev = scopeLocks.get(scope) || Promise.resolve();
  const next = prev.then(fn, fn);
  const tail = next.finally(() => {
    if (scopeLocks.get(scope) === tail) scopeLocks.delete(scope);
  });
  scopeLocks.set(scope, tail);
  return next;
}

export function buildVoiceTurnHint(speaker = {}, mode = 'continuous') {
  const lines = [
    '【语音通道场景】你当前正通过家里的小爱音箱进行实时语音对话。',
    '请直接用 1~3 句自然口语回复（一般不超过 80 字，查资料不超过 120 字）。',
    '不要输出表情包标签、链接、Markdown 或括号动作描写。',
  ];
  if (speaker?.spokenName) {
    lines.push(`当前说话人是：${speaker.spokenName}（${speaker.displayName || speaker.role}）。`);
  } else {
    lines.push('当前说话人是家庭成员之一，未明确具体身份：请自然接话，不要硬猜称呼。');
  }
  if (mode === 'single') lines.push('这是一次单轮对话，直接干脆接住即可。');
  return lines.join('\n');
}
