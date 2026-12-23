import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { XiaoAiBridge } from '../src/bridge.mjs';
import { NativeTtsSpeaker } from '../src/speaker.mjs';
import { AuditLog } from '../src/audit-log.mjs';

test('Full E2E mock flow: watermark -> ignore -> summon -> followup -> switch -> echo -> exit', async () => {
  const tmpLog = path.join(os.tmpdir(), `xiaoai-bridge-test-${Date.now()}.jsonl`);
  let fakeNow = 100_000;
  let conversations = [{ requestId: 'old-1', time: 90_000, query: '召唤小猫', answers: [] }];
  const calls = { abort: 0, tts: [], wakeUp: 0, chat: [] };

  const miClient = {
    getConversations: async () => conversations,
    getStatus: async () => ({ status: 'idle' }),
    abort: async () => { calls.abort++; },
    playText: async (text) => { calls.tts.push(text); return true; },
    wakeUp: async () => { calls.wakeUp++; return true; },
  };
  const backendClient = {
    chat: async (payload) => {
      calls.chat.push(payload);
      return { ok: true, reply: `收到啦(${payload.speaker.role})`, rawReply: `收到啦(${payload.speaker.role})\n<meme>开心</meme>` };
    },
  };
  const speaker = new NativeTtsSpeaker({ miClient, sleepFn: async () => {} });
  const auditLog = new AuditLog(tmpLog);
  const bridge = new XiaoAiBridge({
    miClient,
    backendClient,
    speaker,
    auditLog,
    cfg: { botName: '小猫' },
    log: { info() {}, warn() {}, error() {} },
    sleepFn: async () => {},
    nowFn: () => fakeNow,
  });

  await bridge.initWatermark();
  await bridge.pollOnce();
  assert.equal(calls.chat.length, 0);

  // Normal smart home / pet feeder query ignored
  fakeNow = 105_000;
  conversations = [{ requestId: 'r-1', time: 105_000, query: '给小猫出一份猫粮', answers: [] }];
  await bridge.pollOnce();
  assert.equal(calls.abort, 0);
  assert.equal(calls.chat.length, 0);

  // Instant summon with role lock
  fakeNow = 110_000;
  conversations = [{ requestId: 'r-2', time: 110_000, query: '妈咪找小猫', answers: [] }];
  await bridge.pollOnce();
  assert.equal(calls.chat.length, 0);
  assert.match(calls.tts[0], /小猫来啦妈咪/);
  assert.equal(calls.wakeUp, 1);
  assert.equal(bridge.state.mode, 'ACTIVE');

  // Follow-up inherits speaker role
  fakeNow = 115_000;
  conversations = [{ requestId: 'r-3', time: 115_000, query: '晚上吃什么', answers: [] }];
  await bridge.pollOnce();
  assert.equal(calls.chat.length, 1);
  assert.equal(calls.chat[0].speaker.role, 'family_2');
  assert.equal(calls.wakeUp, 2);

  // Mid-session switch
  fakeNow = 120_000;
  conversations = [{ requestId: 'r-4', time: 120_000, query: '换主人说，明天比赛几点', answers: [] }];
  await bridge.pollOnce();
  assert.equal(calls.chat.length, 2);
  assert.equal(calls.chat[1].speaker.role, 'master');
  assert.equal(calls.wakeUp, 3);

  // Echo dropped
  fakeNow = 122_000;
  conversations = [{ requestId: 'r-echo', time: 122_000, query: '收到啦(master)', answers: [] }];
  await bridge.pollOnce();
  assert.equal(calls.chat.length, 2);

  // Exit speaks goodbye and stops waking up
  fakeNow = 125_000;
  conversations = [{ requestId: 'r-5', time: 125_000, query: '小猫拜拜', answers: [] }];
  await bridge.pollOnce();
  assert.equal(bridge.state.mode, 'IDLE');
  assert.equal(calls.wakeUp, 3);
  assert.match(calls.tts.at(-1), /先回去歇着啦/);

  const logLines = fs.readFileSync(tmpLog, 'utf8').trim().split('\n');
  assert.equal(logLines.length, 4);
  fs.rmSync(tmpLog, { force: true });
});
