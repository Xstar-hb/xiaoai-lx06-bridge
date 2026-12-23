import fs from 'node:fs';
import path from 'node:path';

export class AuditLog {
  constructor(filePath = './logs/conversations.jsonl', { maxBytes = 5 * 1024 * 1024 } = {}) {
    this.filePath = filePath;
    this.maxBytes = maxBytes;
    fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  }

  record(entry) {
    try {
      if (fs.existsSync(this.filePath)) {
        const st = fs.statSync(this.filePath);
        if (st.size >= this.maxBytes) {
          const rotated = `${this.filePath}.${Date.now()}.bak`;
          fs.renameSync(this.filePath, rotated);
          try { fs.chmodSync(rotated, 0o600); } catch {}
        }
      }
      const line = JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n';
      fs.appendFileSync(this.filePath, line, { encoding: 'utf8', mode: 0o600 });
      try { fs.chmodSync(this.filePath, 0o600); } catch {}
    } catch {
      // Audit log failure must never block voice replies
    }
  }
}
