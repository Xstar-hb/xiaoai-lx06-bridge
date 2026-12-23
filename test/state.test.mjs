import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, createStateConfig, evaluateTurn } from '../src/state.mjs';

const cfg = createStateConfig({ botName: '小猫', idleTimeoutMs: 240_000 });

test('IDLE ignores smart home, pet feeder, and casual mentions of botName', () => {
  const s0 = createInitialState();
  for (const q of [
    '今天天气咋样',
    '给小猫出一份猫粮',
    '用喂食器给猫出一份猫粮',
    '播放小猫',
    '小猫今晚吃啥',
    '打开客厅灯',
  ]) {
    const r = evaluateTurn(s0, { text: q, now: 1000 }, cfg);
    assert.equal(r.action, 'ignore', `expected ignore for ${q}`);
    assert.equal(r.nextState.mode, 'IDLE');
  }
});

test('Explicit IDLE exit like 小猫退下吧 confirms audibly without waking up', () => {
  for (const q of ['小猫退下吧', '退出小猫', '小猫拜拜', '小猫回去吧']) {
    const r = evaluateTurn(createInitialState(), { text: q, now: 1000 }, cfg);
    assert.equal(r.action, 'exit', `expected exit for ${q}`);
    assert.equal(r.nextState.mode, 'IDLE');
  }
});

test('Only summon enters ACTIVE, smart home commands pass through during ACTIVE, exits cleanly', () => {
  let r = evaluateTurn(createInitialState(), { text: '召唤小猫', now: 1000 }, cfg);
  assert.equal(r.action, 'summon_enter');
  assert.equal(r.nextState.mode, 'ACTIVE');

  r = evaluateTurn(createInitialState(), { text: '妈咪找小猫', now: 1000 }, cfg);
  assert.equal(r.action, 'summon_enter');
  assert.equal(r.speaker.role, 'family_2');

  r = evaluateTurn(r.nextState, { text: '今天累死了', now: 5000 }, cfg);
  assert.equal(r.action, 'reply_and_wakeup');
  assert.equal(r.speaker.role, 'family_2');

  for (const shCmd of [
    '用喂食器给猫出一份猫粮',
    '给小猫出一份猫粮',
    '那你帮我把所有灯都关了吧',
    '把两个显示器的灯都打开吧',
    '把电热毯调成一挡',
  ]) {
    const sh = evaluateTurn(r.nextState, { text: shCmd, now: 7000 }, cfg);
    assert.equal(sh.action, 'ignore', `expected smartHome ignore for ${shCmd}`);
    assert.equal(sh.nextState.mode, 'ACTIVE');
  }

  r = evaluateTurn(r.nextState, { text: '换主人跟你说，明天天气如何', now: 9000 }, cfg);
  assert.equal(r.action, 'reply_and_wakeup');
  assert.equal(r.speaker.role, 'master');

  r = evaluateTurn(r.nextState, { text: '刚才朋友跟我说再见之后我就回家了你猜我买了啥', now: 12000 }, cfg);
  assert.equal(r.action, 'reply_and_wakeup');
  assert.equal(r.nextState.mode, 'ACTIVE');

  for (const exitWord of ['退出', '退下吧', '没事了', '拜拜', '小猫拜拜']) {
    const ex = evaluateTurn(r.nextState, { text: exitWord, now: 15000 }, cfg);
    assert.equal(ex.action, 'exit', `expected exit for ${exitWord}`);
    assert.equal(ex.nextState.mode, 'IDLE');
  }
});

test('ACTIVE expires back to IDLE after idleTimeoutMs', () => {
  const active = { mode: 'ACTIVE', speaker: { role: 'master' }, lastActiveAt: 1000 };
  const r = evaluateTurn(active, { text: '今天天气咋样', now: 1000 + 250_000 }, cfg);
  assert.equal(r.action, 'ignore');
  assert.equal(r.nextState.mode, 'IDLE');
});
