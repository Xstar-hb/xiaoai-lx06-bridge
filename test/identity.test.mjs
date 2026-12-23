import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SPEAKERS, resolveCommandSpeaker, extractVoiceprintHint, fallbackSpeaker } from '../src/identity.mjs';

test('resolveCommandSpeaker identifies configured family roles and mid-session switches', () => {
  assert.equal(resolveCommandSpeaker('主人找小猫', DEFAULT_SPEAKERS)?.role, 'master');
  assert.equal(resolveCommandSpeaker('妈咪找小猫', DEFAULT_SPEAKERS)?.role, 'family_2');
  assert.equal(resolveCommandSpeaker('换妈咪跟你说', DEFAULT_SPEAKERS)?.role, 'family_2');
  assert.equal(resolveCommandSpeaker('主人别说了换妈咪说', DEFAULT_SPEAKERS)?.role, 'family_2');
  assert.equal(resolveCommandSpeaker('召唤小猫', DEFAULT_SPEAKERS), null);
});

test('extractVoiceprintHint matches optional configured nickname in answers', () => {
  const rec = { answers: [{ type: 'TTS', tts: { text: '你好呀，阿明' } }] };
  assert.equal(extractVoiceprintHint(rec, { '阿明': 'master' }, DEFAULT_SPEAKERS)?.role, 'master');
  assert.equal(extractVoiceprintHint(rec, {}, DEFAULT_SPEAKERS), null);
});

test('fallbackSpeaker returns neutral family member', () => {
  const s = fallbackSpeaker();
  assert.equal(s.role, 'family_member');
  assert.equal(s.id, null);
});
