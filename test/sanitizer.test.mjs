import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSpokenReply, splitIntoChunks, isLikelyEcho } from '../src/sanitizer.mjs';

test('cleanSpokenReply strips tags, urls, emojis and applies custom replacements', () => {
  const out = cleanSpokenReply(
    'Master_1 你看 https://example.com 太好笑了 😂\n<meme>开心</meme>\nFamily_2 也在 <voice>',
    { replacements: [['Master_1', '主人'], ['Family_2', '妈咪']] }
  );
  assert.equal(out, '主人 你看 太好笑了，妈咪 也在');
});

test('cleanSpokenReply trims long text at sentence boundary', () => {
  const longText = '今天天气非常不错。早上有点凉，建议穿件薄外套。中午太阳出来以后就很暖和了。' + '补充内容'.repeat(40);
  const out = cleanSpokenReply(longText, { maxTotalChars: 60 });
  assert.ok([...out].length <= 60);
  assert.ok(out.endsWith('。'));
});

test('splitIntoChunks splits cleanly within maxChunkChars', () => {
  const text = '第一句话稍微长一点看看会不会拆开。第二句话继续说点日常聊天的内容。第三句话收个尾超过单段上限！';
  const chunks = splitIntoChunks(text, { maxChunkChars: 35 });
  assert.ok(chunks.length >= 2);
  for (const c of chunks) assert.ok([...c].length <= 35);
});

test('isLikelyEcho detects recent echo and ignores expired or unrelated utterances', () => {
  const recent = [{ text: '我也馋了，要不点烧烤或者煮包面', at: 10_000 }];
  assert.equal(isLikelyEcho('我也馋了要不点烧烤', recent, { now: 13_000 }), true);
  assert.equal(isLikelyEcho('我也馋了要不点烧烤', recent, { now: 20_000 }), false);
  assert.equal(isLikelyEcho('今天晚上想吃火锅', recent, { now: 13_000 }), false);
});
