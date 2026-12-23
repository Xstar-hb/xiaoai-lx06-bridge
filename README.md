# xiaoai-lx06-bridge

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/Node.js-%3E%3D20-339933.svg)](package.json)

**零拆机、零刷机、零新增公网端口**，将小米 **小爱音箱 Pro（`LX06`）** 接入自定义大模型 / AI 伴侣后端（如 `dsh-qq`、OpenAI 兼容服务等）的轻量级 Node.js 云端桥接器 + 完整 **Agent Skill**。

本项目沉淀自真实 LX06 家庭多成员场景的完整联调与避坑实践，支持：
- **零侵入 & 1 分钟彻底回滚**：不改音箱固件、不新增公网入站端口、独立 `systemd` 服务，停服即刻还原 100% 原厂小爱。
- **严格显式召唤 + 智能家居防误触**：平时说「开灯 / 关电热毯 / 给猫出猫粮 / 查天气」完全归原厂小爱，零干扰；仅在喊 `召唤<名字>` 时才进入连续对话模式。
- **真·连续对话续麦**：播报完毕自动下发 LX06 MIoT `[5, 3]` 唤醒指令，顶部亮灯期间免喊「小爱同学」直接连聊；超时自动退回原厂。
- **多人家庭身份识别组合拳**：支持专属召唤口令锁定整轮身份（如「主人找XX / 妈咪找XX」）、对话中途切人、以及可选声纹称呼线索解析，未知时安全回落中性家庭视角不乱猜。
- **实测避坑内置**：并行静音标点抢断、纯召唤零 LLM 秒回、`exitSpeakDelayMs` 防原生退下吞音、6 秒双字回声自激过滤、`conversations.jsonl`（`0600`）对话回溯日志。
- **内置 Agent Skill**：[`skills/xiaoai-lx06-bridge/SKILL.md`](skills/xiaoai-lx06-bridge/SKILL.md) 可直接供 Claude Code / Antigravity / Cursor / Gemini CLI 等 AI Agent 复用。

---

## 架构总览

```text
+--------------------+     HTTPS (仅出网)     +---------------------------+
| 家里小爱音箱 Pro   | <====================> |   小米云端 MiNA / MIoT    |
|     (LX06)         |  语音转字 / [5,1] / [5,3] |  conversation / action   |
+--------------------+                        +-------------+-------------+
                                                            ^
                                         仅出网 HTTPS（零新增公网入站端口）
                                                            v
+============================== 你的云主机 / 本地主机 ==============================+
|  xiaoai-lx06-bridge (Node.js ESM)  --127.0.0.1-->  你的 LLM / AI 伴侣后端         |
|   - state.mjs       显式召唤 / 智能家居放行 / 退出   (可参考 examples/ 静默共享记忆) |
|   - identity.mjs    身份锁定 / 中途切人 / 声纹线索                                  |
|   - sanitizer.mjs   口语清洗 / 按句分段 / 6s 回声过滤                               |
|   - mi-client.mjs   mi-service-lite 封装与并行抢断                                  |
|   - speaker.mjs     V1 原厂 TTS（预留 V2 自定义音频 URL 扩展位）                    |
+==================================================================================+
```

---

## 快速上手

### 1. 安装与运行测试

```bash
git clone https://github.com/Xstar-hb/xiaoai-lx06-bridge.git
cd xiaoai-lx06-bridge
npm install --omit=dev
npm test
```

### 2. 准备配置文件与小米凭证（权限 `0600`）

```bash
cp config.example.json config.json
mkdir -p credentials logs && chmod 700 credentials logs
chmod 600 config.json
```

编辑 `config.json`，按需修改 `botName`（你的 AI 名字）、`backendUrl`、`speakers` 与 `goodbyeText`。

在 `credentials/mi-auth.json`（`chmod 600`）填入绑定音箱的小米数字 ID（米家 App → 我的 → 点头像查看）与设备名：

```json
{
  "userId": "YOUR_NUMERIC_XIAOMI_ID",
  "password": "YOUR_PASSWORD",
  "did": "小爱音箱Pro"
}
```

> **云服务器避坑（`securityStatus: 16` 异地风控）**：如果在云主机上登录反复触发异地安全验证，直接在电脑浏览器登录 `https://account.xiaomi.com` → `F12` → `Application → Cookies` 复制 `passToken`，按 [lx06-miot-and-pitfalls.md](skills/xiaoai-lx06-bridge/references/lx06-miot-and-pitfalls.md) 预填到 `credentials/.mi.json`（`chmod 600`）即可秒过。

### 3. 运行只读真机探针

```bash
# 查看设备列表、最近对话 JSON 结构（可顺便确认有无声纹称呼线索）
node scripts/probe-lx06.mjs

# 可选：单次实测 LX06 [5, 1] TTS 播报与 [5, 3] 自动续麦
node scripts/probe-lx06.mjs --limit 1 --test-tts "音箱通道连接成功啦"
node scripts/probe-lx06.mjs --limit 1 --test-wakeup
```

### 4. 配置 2 条「小爱训练计划」（强烈推荐，体验质变）

打开手机 **小爱同学 App → 小爱训练计划**：
1. **召唤零抢答**：我说 `召唤小猫` / `主人找小猫` / `妈咪找小猫` → 小爱回复 `嗯`
2. **防止 LX06 本地吞掉「退下吧」**：我说 `退下吧` / `退下` / `小猫退下` → 小爱回复 `嗯`
   *(原因：LX06 本地固件会把纯「退下吧」直接当取消唤醒拦截掉、不上传小米云端；加入训练计划后会走云端记录，桥接即可 100% 收到并清晰播报道别语退出。)*

### 5. 启动常驻服务

参考 `systemd/xiaoai-bridge.service.example` 配置并启用 `systemd` 服务，或直接运行 `npm start`。

---

## 作为 Agent Skill 使用

仓库内的 [`skills/xiaoai-lx06-bridge/`](skills/xiaoai-lx06-bridge/) 遵循 [Agent Skills](https://agentskills.io) 规范，可直接复制到你的 Agent Skills 目录（如 `~/.agents/skills/xiaoai-lx06-bridge` 或 `~/.gemini/config/skills/xiaoai-lx06-bridge`），让 AI 编程助手在接入或排障小爱音箱 Pro（LX06）时自动复用全部 MIoT 映射、风控绕过与避坑经验。

---

## 方案 A 的边界与后续升级（V2 / 方案 B）

- **方案 A 物理天花板**：免刷机云端轮询无法拦截音箱发往小米云端的原始音频，在常规多轮聊天中原厂小爱偶尔仍会抢出半秒内几个字再被并行静音抢断。
- **V2 自定义音色扩展位**：`src/speaker.mjs` 已预留 `CustomAudioUrlSpeaker` 接口，开启短时效静态音频入口后即可无缝接入阿里云 CosyVoice / Edge-TTS 等专属音色。
- **彻底 0 抢答升级路线（方案 B）**：如需自定义唤醒词（「直接喊 AI 名字」）与 0 抢答原声体验，可对 LX06 刷入 `Open-XiaoAI` 接管底层音频，后端回环接口与记忆同步逻辑完全复用。

---

## License

MIT
