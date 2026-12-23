export function cleanSpokenReply(raw, { maxTotalChars = 140, replacements = [] } = {}) {
  let s = String(raw || '');
  s = s.replace(/<\s*(?:meme|mem|img|image|emoji|sticker|voice|skip)[^>]*>[\s\S]*?<\s*\/\s*(?:meme|mem|img|image|emoji|sticker|voice|skip)\s*>/gi, '');
  s = s.replace(/<\s*\/?\s*(?:voice|meme|skip)\s*\/?>/gi, '');
  s = s.replace(/https?:\/\/\S+/gi, '');
  s = s.replace(/\[(?:图片|表情|表情包|语音|视频|文件|转发|回复)[^\]]*\]/g, '');

  for (const [pattern, target] of replacements) {
    if (!pattern) continue;
    const re = pattern instanceof RegExp ? pattern : new RegExp(String(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    s = s.replace(re, String(target || ''));
  }

  s = s.replace(/\p{Extended_Pictographic}/gu, '');
  s = s.replace(/[*#`_~<>|]/g, '');
  s = s.replace(/\r?\n+/g, '，');
  s = s.replace(/\s+/g, ' ').replace(/\s*[，,]\s*/g, '，').replace(/，{2,}/g, '，').replace(/^[，,\s]+|[，,\s]+$/g, '').trim();

  if (!s) return '';
  const chars = [...s];
  if (chars.length <= maxTotalChars) return s;

  const sliced = chars.slice(0, maxTotalChars).join('');
  const lastStop = Math.max(
    sliced.lastIndexOf('。'),
    sliced.lastIndexOf('！'),
    sliced.lastIndexOf('？'),
    sliced.lastIndexOf('!'),
    sliced.lastIndexOf('?')
  );
  if (lastStop >= Math.floor(maxTotalChars * 0.45)) {
    return sliced.slice(0, lastStop + 1).trim();
  }
  return sliced.replace(/[，,、；;]+$/, '').trim();
}

export function splitIntoChunks(text, { maxChunkChars = 80 } = {}) {
  const s = String(text || '').trim();
  if (!s) return [];
  if ([...s].length <= maxChunkChars) return [s];

  const sentences = s.match(/[^。！？!?；;]+[。！？!?；;]?/g) || [s];
  const chunks = [];
  let buf = '';

  for (const seg of sentences) {
    const piece = seg.trim();
    if (!piece) continue;
    if ([...buf, ...piece].length <= maxChunkChars) {
      buf += piece;
      continue;
    }
    if (buf) {
      chunks.push(buf);
      buf = '';
    }
    const pieceChars = [...piece];
    if (pieceChars.length <= maxChunkChars) {
      buf = piece;
    } else {
      for (let i = 0; i < pieceChars.length; i += maxChunkChars) {
        chunks.push(pieceChars.slice(i, i + maxChunkChars).join(''));
      }
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

function normalizeForEcho(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s，。！？!?,.;；:：、'"“”‘’（）()\[\]【】]/g, '');
}

function bigrams(s) {
  const set = new Set();
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  return set;
}

export function isLikelyEcho(query, recentSpokenList = [], { now = Date.now(), windowMs = 6000, threshold = 0.72 } = {}) {
  const q = normalizeForEcho(query);
  if (!q || q.length < 2) return false;
  const qBi = bigrams(q);

  for (const item of recentSpokenList) {
    if (!item || (now - Number(item.at || 0)) > windowMs) continue;
    const t = normalizeForEcho(item.text);
    if (!t || t.length < 2) continue;
    if (t.includes(q) && q.length >= 4) return true;
    const tBi = bigrams(t);
    let overlap = 0;
    for (const bg of qBi) if (tBi.has(bg)) overlap++;
    const denom = Math.min(qBi.size, tBi.size);
    if (denom > 0 && (overlap / denom) >= threshold) return true;
  }
  return false;
}
