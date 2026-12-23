import { splitIntoChunks } from './sanitizer.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** V1: Native LX06 TTS via MIoT [5, 1] (zero inbound public ports required) */
export class NativeTtsSpeaker {
  constructor({ miClient, maxChunkChars = 80, sleepFn = sleep } = {}) {
    this.miClient = miClient;
    this.maxChunkChars = maxChunkChars;
    this.sleep = sleepFn;
  }

  async speak(text) {
    const chunks = splitIntoChunks(text, { maxChunkChars: this.maxChunkChars });
    if (!chunks.length) return false;
    for (const chunk of chunks) {
      const ok = await this.miClient.playText(chunk);
      if (!ok) return false;
      await this.#waitUntilDone(chunk);
    }
    return true;
  }

  async #waitUntilDone(chunk) {
    const charCount = [...chunk].length;
    const minWaitMs = Math.min(18_000, Math.max(1200, charCount * 230));
    await this.sleep(minWaitMs);

    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const st = await this.miClient.getStatus().catch(() => null);
      if (!st || st.status !== 'playing') break;
      await this.sleep(400);
    }
  }
}

/** V2 Extension Seam: Custom TTS (e.g. CosyVoice / Edge-TTS) played via signed temporary audio URL */
export class CustomAudioUrlSpeaker {
  async speak() {
    throw new Error('CustomAudioUrlSpeaker is a V2 extension seam (requires an accessible HTTP MP3 URL endpoint)');
  }
}
