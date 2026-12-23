---
name: xiaoai-lx06-bridge
description: >-
  Use when connecting a Xiaomi XiaoAi Speaker Pro (LX06) or similar MiNA/MIoT
  smart speaker to a custom LLM, AI companion, or IM bot without flashing, or
  when diagnosing mi-service-lite securityStatus 16 login loops, native XiaoAi
  reply preemption, MIoT [5,3] continuous wake-up, smart-home false triggers,
  multi-user speaker identity, or locally swallowed exit phrases like "退下吧".
---

# XiaoAi Speaker Pro (LX06) Zero-Flash LLM Bridge

## Overview

Connect a Xiaomi XiaoAi Speaker Pro (`LX06`, `xiaomi.wifispeaker.lx06`) to an existing LLM or AI companion backend via a standalone Node.js ESM cloud bridge (`mi-service-lite`) with **zero flashing, zero new inbound public ports, and 1-minute rollback**.

**Core principle:** Probe real hardware (`node scripts/probe-lx06.mjs`) and lock down auth/memory backups *before* writing bridge logic, and keep pure state/identity/sanitization functions decoupled from Xiaomi cloud I/O.

## Architecture Selection: Plan A vs Plan B

| Dimension | Plan A: Cloud Polling Bridge (This Skill) | Plan B: Hardware Flash (`Open-XiaoAI`) |
| :--- | :--- | :--- |
| Flashing / risk | Zero disassembly, zero brick risk, 1-min rollback | Disassemble LX06, Micro-USB flash, SSH root |
| Public ports | **0** (outbound HTTPS to Xiaomi cloud + `127.0.0.1` loopback backend) | Local/LAN WebSocket or tunnel |
| Wake word | `小爱同学` + explicit summon (`召唤XX`), then `[5, 3]` continuous wake-up | Custom wake word directly |
| Native preemption | ~0.3–0.5s native reply leak is a hard cloud-polling physics floor (mitigated by parallel preemption + 小爱训练计划) | 0 native reply leak (mic audio intercepted locally) |
| Voice output | Native LX06 TTS `[5, 1]` (0 ports) or custom TTS MP3 URL (requires 1 audio endpoint) | Direct audio stream (e.g., CosyVoice / Edge-TTS) |
| Speaker ID | `conversation` JSON omits `speakerId`; use summon role-lock + optional voiceprint nickname map | Real audio stream enables local speaker embedding |

## Quick Reference (Verified on `xiaomi.wifispeaker.lx06`)

| Capability | Verified Mechanism | Notes |
| :--- | :--- | :--- |
| Poll user utterances | `miNA.getConversations({ limit: 2 })` | Lock startup watermark (`max(record.time, Date.now())`) to skip history |
| Native TTS playback | `miIOT.doAction(5, 1, [text])` | Fallback: `miNA.play({ tts: text })`; chunk <= 80 chars |
| Continuous wake-up | `miIOT.doAction(5, 3)` | Wait `max(1200, chars * 230)ms` + status idle + `450ms` buffer |
| Fast native preemption | `miIOT.doAction(5, 1, ["，"])` | Run **in parallel** with backend LLM call; never block LLM on abort |
| Speaker volume range | MIoT `siid=2, piid=1` (`6..100`) | Hardware minimum is `6`, not `0` |
| Auth cache isolation | `process.chdir(credDir)` before `getMiNA/getMiIOT` | `mi-service-lite` writes `.mi.json` in `cwd`; enforce `chmod 600` |

Read [references/lx06-miot-and-pitfalls.md](./references/lx06-miot-and-pitfalls.md) for the complete MIoT-Spec table, `securityStatus: 16` `passToken` procedure, and 小爱训练计划 recipes.

## Hard-Won Pitfalls & Mandatory Guardrails

### 1. Cross-IP Login Loop (`securityStatus: 16`)
Cloud VPS IPs differ from the user's home IP, so password login triggers `securityStatus: 16` and `mi-service-lite` generates a fresh random `deviceId` on every failed run.
- **Fix:** Seed `credentials/.mi.json` (`chmod 600`) with a fixed `deviceId` and the user's browser `passToken` from `https://account.xiaomi.com` Cookies for both `mina` and `miiot`. Never log or commit `passToken` or passwords.

### 2. Never Use Loose Keyword Matching in `IDLE`
If the AI companion shares a name with a real pet or common word (e.g. `"给小猫出一份猫粮"`), matching `/botName/` in `IDLE` hijacks everyday smart-home commands.
- **Fix:** Require explicit summon phrases (`召唤<botName>`, `<alias>找<botName>`) to enter `ACTIVE`. Add a `smartHomeGuardRe` covering both `"打开/关闭<device>"` and `"把<device>打开/关了/调成"` plus pet-feeder/alarm phrases even while `ACTIVE`.

### 3. Bare `"退下吧"` Is Swallowed by LX06 Local Firmware
LX06 intercepts bare `"退下吧"` / `"退下"` locally as a built-in cancel-wakeup command and **never uploads it to Xiaomi cloud `conversation`**. The bridge never sees it and stays stuck in `ACTIVE`.
- **Fix (two-pronged):**
  1. Support cloud-routed exit phrases (`<botName>拜拜`, `退出<botName>`, `<botName>回去吧`, `没事了退下吧`).
  2. Configure a 5-second **小爱训练计划** rule in the XiaoAi App mapping `"召唤<botName>"` and `"退下吧"` to reply `"嗯"`. This both silences native chatter on summon AND forces `"退下吧"` into the cloud log so the bridge hears it and speaks a goodbye (`exitSpeakDelayMs: 350` prevents LX06 teardown from swallowing TTS).

### 4. Eliminate Serial Dead-Air Latency
Running multi-call `abort()` serially before calling the LLM, then calling `abort()` again before `playText()`, creates 1.5–3s of awkward silence after cutting off native XiaoAi.
- **Fix:**
  - Pure summon (`召唤<botName>` with no question) replies immediately with a zero-LLM greeting and triggers `[5, 3]`.
  - Normal turns run a **single** punctuation preemption `doAction(5, 1, ["，"])` **in parallel** (`Promise.all`) with the backend LLM request, then send `playText(reply)` directly.

### 5. Shared Memory Without Group-Chat Spam
When bridging into an existing IM/companion bot (see `examples/external-chat-adapter.mjs`):
- Expose the adapter strictly on `127.0.0.1` with a dedicated `chmod 600` constant-time-verified header token.
- Serialize writes per `scope` and append to both RAM ring buffer and disk history **without invoking IM send APIs**.
- Inject spoken-style + speaker-identity instructions only as transient per-turn hints—never mutate persisted persona files.

### 6. Safety & 1-Minute Rollback Checklist
- Snapshot existing bot memory/data before any edits and keep `.bak` copies of any patched upstream file.
- Run the bridge in its own directory and `systemd` unit (`UMask=0077`) so `systemctl disable --now <service>` instantly restores 100% stock XiaoAi behavior.
- Never touch or restart existing IM client daemons when deploying or rolling back the bridge.
