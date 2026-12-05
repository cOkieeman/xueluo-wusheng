# 哀鸿 · 雪落无声（XueLuo WuSheng）

> 顺治六年早春北京 · Local-First 单故事 AI 互动叙事游戏（Windows 桌面端 + Android 独立 APK）

## 当前版本 v0.6.0

- 收录第 20 轮长局实跑的 28 项修复，涵盖 16,000 字近期上下文、跨夜记忆、全程防八股和人物去留联动、时钟、《礼拜》插图、相认与场外问答隔离、自定义目标快进、改写重发和首次检定说明。
- 调整机械报时、快进时间写法、旁白人称、翩翩的交谈分寸和系统式总结。稳定提示前置，兼容 Anthropic 缓存标记和代理回退。
- 林翩翩 15 张华贵冬装差分更新为 `winter-sumptuous-v0.6.0`，素材验收记录为身体锚点 0 像素位移。内置体验包可切换 GLM-4.7、MiniMax-M4、Claude Opus 5 和 Gemini 3.1 Pro，Windows、Android 与浏览器均可导出优化诊断日志。

本地发行包含 Windows 便携版、Android 正式签名版与 Debug 覆盖版，并提供完整发布与源码总包。版本变更、产物大小与验签结果见[发布记录](CHANGELOG.md)。

## 项目简介

《哀鸿·雪落无声》是一款**完全本地优先（Local-First）**的单故事 AI 互动叙事与轻跑团游戏，基于故事基线 `v20.0` 构建（支持自动升级既有 `v19.0` 存档），无需搭建任何中心后端服务器：

- **确定性本地规则引擎（`packages/engine/`、`packages/contracts/`）**：
  - 采用 **Stage 1 作家 + Stage 2 填表员**双步叙事架构，将自然文学行文与结构化事件提取解耦，支持可选双模型分流（主模型执笔 + 轻量模型填表）与实时阶段进度反馈；
  - 内置严格结构红线（农历日历 DAG、关键节点门禁、教学骰/普通骰/命运骰锁定、`behind_wall` 与 `unknown_voice` 零剧透隔离、场外 OOC 独立快通道）；
  - 通过四个平台无关驱动端口（`SqliteDriver`、`HttpTransport`、`SecretStore`、`StorySourceLoader`），一套 TypeScript 核心同时运行于 Node/Vitest、Electron Windows 桌面端与 Capacitor Android APK；
  - 支持多存档、故事分支树、回溯与润色/改写事实、口令加密完整存档迁移与 Markdown 小说导出。
- **双端书卷美学客户端（`frontend/`）**：
  - 宣纸日卷 / 寒夜墨卷双主题，内置开源 SIL OFL 1.1 书卷宋体离线子集（`Noto Serif SC`），支持宋体/楷体/黑体、墨韵逐句显文与字号行距实时预览；
  - 33 张高分辨率 WebP 立绘/全场景 11 张背景/7 席正式 CG 离屏预解码双缓冲戏台、时辰光氛、换地题签、飘雪画布与 10 轨古风 OGG 配乐/环境声/拟音；
  - PC 桌面端（Electron 35）支持可拖拽戏台分栏、快捷键与系统文件导出；Android 端（Capacitor 6）支持跟手阻尼三态书卷（赏画 / 图文 / 纯读）、原生 SAF 另存为与分享（存档/小说/画卷）及原生 SQLite 本地持久存储；
  - 客户端本地直连玩家自备大模型 API（支持 OpenAI 兼容、智谱 Coding Plan、DeepSeek、硅基流动、Gemini、Claude 等），密钥仅保存在本机系统加密区。

---

## 目录结构

| 目录 | 说明 |
|---|---|
| `packages/contracts/` | 公共/内部严格 TypeScript 契约、Zod 运行时 Schema 与 S01–S04 夹具 |
| `packages/engine/` | Local-First 领域规则、双步叙事管线、本地 SQLite 仓储迁移与模型直连适配器 |
| `frontend/` | React 19 + TS + Vite 6 + Electron 35 + Capacitor 6 双端客户端 |
| `tests/` | 契约隔离、真实 SQLite 确定性联调与故障注入自动化测试（发布前全量基线 37 个文件 / 530 项测试） |
| `哀鸿·雪落无声_v20.0/` | 默认故事基线只读原稿与插图资源（保留 `哀鸿·雪落无声_v19.0/` 历史基线只读） |
| `docs/` | 架构对齐文档、发布打包手册与验收记录 |
| `.github/workflows/` | Windows 便携版 `.exe` 与 Android `.apk` 云端自动构建工作流 |

---

## 快速开始

### 环境要求
- Node.js `22+`
- 编译 Android APK 另需 JDK `17` 与 Android SDK `34`（也可直接使用 GitHub Actions 云端编译）

### 1. 安装依赖与运行引擎测试
```bash
npm install
npm run check:fixtures
npm run typecheck
npm test
```

### 2. 启动前端开发预览（浏览器）
```bash
cd frontend
npm install
npm run dev
```

### 3. 本地打包 Windows 桌面便携版（`.exe`）
```bash
cd frontend
npm run pack:win
```
输出位于 `frontend/release/`（可选：将 `frontend/.env.builtin.example` 复制为 `frontend/.env.builtin.local` 用于个人私有构建，该文件已被 `.gitignore` 忽略）。

### 4. 本地打包 Android 独立安装包（`.apk`）
```powershell
cd frontend
npm run release:android
```
或在 Windows 上直接双击 `frontend/一键打包安卓APK.cmd`。

---

## 安全与隐私说明

- 本仓库不包含任何 API Key、个人本地存档或二进制发布包；
- 玩家在客户端「小笺」中填写的 API Key 仅保存在本机（Windows DPAPI 加密 / Android 应用私有存储），不会上传至任何第三方中转服务。

## 改动与验收台账

完整开发演进与各阶段验证记录见 [CHANGELOG.md](./CHANGELOG.md)。
