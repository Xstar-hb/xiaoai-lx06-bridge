export const DEFAULT_SPEAKERS = Object.freeze([
  { role: 'master', id: null, displayName: 'Master', spokenName: '主人', aliases: ['主人', '爸爸'] },
  { role: 'family_2', id: null, displayName: 'Family2', spokenName: '妈咪', aliases: ['妈咪', '妈妈'] },
]);

export function fallbackSpeaker() {
  return {
    role: 'family_member',
    id: null,
    displayName: '家里人',
    spokenName: '',
    confidence: 'fallback',
  };
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function resolveCommandSpeaker(text, speakers = DEFAULT_SPEAKERS) {
  const s = String(text || '').trim();
  if (!s || !Array.isArray(speakers) || !speakers.length) return null;

  const matched = [];
  for (const sp of speakers) {
    const aliases = (sp.aliases || []).filter(Boolean).map(escapeRe);
    if (!aliases.length) continue;
    const alt = aliases.join('|');
    const re = new RegExp(`(?:我是|换|叫)?(?:${alt})|(?:${alt})(?:找|叫|喊|来|说|在|回来)`, 'i');
    const explicitSwitchRe = new RegExp(`(?:换|我是)(?:${alt})`, 'i');
    if (re.test(s)) {
      matched.push({ sp, explicitSwitch: explicitSwitchRe.test(s) });
    }
  }

  if (matched.length === 1) {
    const { sp } = matched[0];
    return {
      role: sp.role,
      id: sp.id ?? null,
      displayName: sp.displayName || sp.role,
      spokenName: sp.spokenName || '',
      confidence: 'command',
    };
  }

  if (matched.length > 1) {
    const explicit = matched.filter((m) => m.explicitSwitch);
    if (explicit.length === 1) {
      const { sp } = explicit[0];
      return {
        role: sp.role,
        id: sp.id ?? null,
        displayName: sp.displayName || sp.role,
        spokenName: sp.spokenName || '',
        confidence: 'command',
      };
    }
  }

  return null;
}

export function extractVoiceprintHint(record, nicknameMap = {}, speakers = DEFAULT_SPEAKERS) {
  if (!record || !nicknameMap || typeof nicknameMap !== 'object') return null;
  const answerTexts = (record.answers || [])
    .map((a) => a?.tts?.text || a?.llm?.text || '')
    .filter(Boolean)
    .join('\n');
  if (!answerTexts) return null;

  for (const [nick, role] of Object.entries(nicknameMap)) {
    if (!nick || !answerTexts.includes(nick)) continue;
    const found = speakers.find((sp) => sp.role === role);
    if (found) {
      return {
        role: found.role,
        id: found.id ?? null,
        displayName: found.displayName || found.role,
        spokenName: found.spokenName || '',
        confidence: 'voiceprint',
      };
    }
  }
  return null;
}
