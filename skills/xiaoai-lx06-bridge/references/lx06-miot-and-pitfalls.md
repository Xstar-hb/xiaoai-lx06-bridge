# LX06 MIoT-Spec Reference & Field Troubleshooting

## 1. Official MIoT-Spec for `xiaomi.wifispeaker.lx06`

Fetched from `urn:miot-spec-v2:device:speaker:0000A015:xiaomi-lx06:1`:

| Service (`siid`) | Description | Properties (`piid`) | Actions (`aiid`) |
| :--- | :--- | :--- | :--- |
| `1` | Device Information | `1` Manufacturer, `2` Model, `3` Serial, `4` Firmware | — |
| `2` | Speaker | `1` Volume (`uint8`, range `6..100`, RW), `2` Mute (`bool`, RW) | — |
| `3` | Play Control | `1` Playing State (`uint8`, R/Notify) | `1` Play, `2` Pause, `3` Next, `4` Previous |
| `4` | Microphone | `1` Mute (`bool`, RW) | — |
| `5` | Intelligent Speaker | `1` Text Content, `2` Silent Execution | `1` Play Text (`in: [1]`), `2` Play Music, `3` Wake Up (`in: []`), `4` Play Radio, `5` Execute Text Directive (`in: [1, 2]`) |
| `6` | Clock | — | `1` Stop Alarm |

## 2. Bypassing `securityStatus: 16` via `passToken`

When running `mi-service-lite` on a cloud VPS:
1. Log into `https://account.xiaomi.com` in a desktop browser.
2. Open DevTools (`F12`) → **Application** → **Cookies** → `https://account.xiaomi.com` → copy the `passToken` value.
3. Seed `credentials/.mi.json` (`chmod 600`) with a fixed `deviceId` so Xiaomi stops seeing a new random device on every attempt:

```json
{
  "mina": {
    "deviceId": "android_xiaoai_lx06_bridge",
    "pass": { "passToken": "YOUR_PASSTOKEN" }
  },
  "miiot": {
    "deviceId": "android_xiaoai_lx06_bridge",
    "pass": { "passToken": "YOUR_PASSTOKEN" }
  }
}
```

4. Create `credentials/mi-auth.json` (`chmod 600`):

```json
{
  "userId": "YOUR_NUMERIC_XIAOMI_ID",
  "password": "YOUR_PASSWORD",
  "did": "小爱音箱Pro"
}
```

5. Run the read-only probe: `node scripts/probe-lx06.mjs`

## 3. Observed `device_profile/v2/conversation` Record Schema

Real LX06 records expose only these keys:
`["bitSet", "answers", "time", "query", "requestId", "illegalContent"]`

- No `speakerId` or raw voiceprint biometric field is returned.
- However, if a user has a nickname/voiceprint set in XiaoAi, native `answers[].tts.text` or `answers[].llm.text` may include that nickname (e.g., `"好的XX，..."`), which `extractVoiceprintHint()` can optionally map via `voiceprintNicknameMap`.
- For reliable multi-user households, use explicit summon phrases (`主人找小猫` / `妈咪找小猫`) + mid-session switching (`换主人说` / `换妈咪说`) with a neutral `family_member` fallback.

## 4. Recommended 小爱训练计划 Rules (XiaoAi App)

Adding two 5-second training rules dramatically improves Plan A UX:

1. **Zero-chatter summon**
   - **When I say:** `召唤小猫` / `主人找小猫` / `妈咪找小猫`
   - **XiaoAi replies:** `嗯`
2. **Cloud-visible exit (prevents local firmware swallowing `"退下吧"`)**
   - **When I say:** `退下吧` / `退下` / `小猫退下`
   - **XiaoAi replies:** `嗯`

## 5. Continuous Conversation UX (Indicator Light Rule)

- **Top LED ring ON:** LX06 `[5, 3]` wake-up succeeded; speak directly without saying `"小爱同学"`.
- **Top LED ring OFF (within `idleTimeoutMs`, default 4 min):** LX06's ~8–10s hardware listening window closed, but the bridge is still `ACTIVE`. Say `"小爱同学"` + your question directly (no need to re-summon); after replying, the ring lights up again automatically.
- **After exit phrase or 4-min timeout:** Bridge returns to `IDLE`; 100% of normal queries go straight to stock XiaoAi.

## 6. Clean 1-Minute Rollback

```bash
systemctl disable --now xiaoai-bridge.service
rm -f /etc/systemd/system/xiaoai-bridge.service && systemctl daemon-reload
# Restore any patched backend route from .bak and reload only the backend daemon
# Optionally wipe credentials & directory: rm -rf /opt/xiaoai-lx06-bridge
```
