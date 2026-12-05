# Codex `v0.6.0` 全平台打包、校验与发布交接单（用户显式临时授权前端出包）

- **制定日期**：2026-12-05
- **授权说明**：用户已明确授权 Codex 本次仅执行 **`v0.6.0` 版本号升级、PC/Android 打包脚本、发布文档更新、产物校验与 Git 推送**（不改任何前端业务逻辑代码），严禁修改 `哀鸿·雪落无声_v20.0/` 与 `哀鸿·雪落无声_v19.0/`。
- **前置已完备基线**：
  - 后端：`37 files / 530 tests` 全绿（含第 20 轮 28 项修复 + 5 处去 AI 味 + Prompt 前缀缓存 + MiniMax-M4 `effort="low"` 协议适配）；
  - 前端：已完成 4 线路内置自由切换（GLM-4.7 / MiniMax-M4 / Claude Opus 5 / Gemini 3.1 Pro）、三端优化诊断日志导出、第 20 轮前端修复（#9/#11/#13/#15/#19）、**全套 15 张林翩翩冬日服饰差分立绘升级（`winter-v0.6.0`，已部署至 `frontend/public/media/v0.1/`）**，并已备好 `frontend/scripts/build-all-in-one-zip.py`。

---

## 一、零泄密与清理红线（必须严格遵守）

1. **严禁打印或提交任何密钥/签名库**：
   - `frontend/.env.builtin.local`、`frontend/electron/builtin-model.local.json`、`frontend/dist/builtin-model.local.json`、`frontend/.android-release/`、`*.jks`、`*.keystore`、`keystore.properties` **绝不可被 `git add`、绝不可出现在 `03_完整项目源码与原稿/` 中、绝不可打印 API Key**；
2. **严禁提交 `.github/` 与 `.codex-attachments/`**：
   - 当前 GitHub Token 无 `workflow` 权限，且 `.codex-attachments/` 为临时附件目录；`git add` 时必须保持这两者处于未跟踪状态（不要 `git add -A` 把它们加进去！）；
3. **清理旧包红线**：
   - 本次出包完成后，可清理被取代的 `v0.5.0` 二进制包（`frontend/release/雪落无声_0.5.0_*` 与根目录 `雪落无声_v0.5.0_完整发布与源码包.zip`）；
   - **严禁删除或触碰用户保留的历史 `0.3.1` 归档文件**。

---

## 二、执行步骤（按顺序全部执行）

### Step 1｜升级版本号至 `0.6.0` 并更新发布文档
1. 修改 `frontend/package.json`：`"version": "0.5.0"` → `"version": "0.6.0"`；
2. 修改 `frontend/src/settings/SettingsView.tsx`（约 L1284）：兜底版本号 `'0.5.0'` → `'0.6.0'`；
3. 更新 `CHANGELOG.md`（在顶部追加 **`v0.6.0`** 完整变更章节，涵盖：第 20 轮实跑 28 项修复、5 处去 AI 味文风微调、Prompt 前缀缓存与 Anthropic `cache_control`、GLM-4.7 + MiniMax-M4 双内置线路自由切换、三端优化诊断日志导出、以及 `37 files / 530 tests` 与双真模型实测摘要），并同步更新 `README.md` 中的当前版本信息（待 Step 2–4 出完包后再补填精确产物文件大小）。

### Step 2｜打包 Windows 绿色便携版（含最新引擎与双内置）
在 `frontend/` 目录用 PowerShell 执行（注意 Windows PowerShell 下必须用 `npm.cmd` / `npx.cmd`）：
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-win-release.ps1
```
- 核对 `stage-builtin-model.mjs` 输出确认封装了当前 `.env.builtin.local` 配置的全部 4 条内置线路（GLM-4.7 / MiniMax-M4 / Claude Opus 5 / Gemini 3.1 Pro，零打印密钥）；
- 核对产出：`frontend/release/雪落无声_0.6.0_绿色便携版.exe` 存在且大小正常（~110 MB）；
- 核对 `frontend/dist-electron/engine.mjs` 已是最新编译时间戳且含新代码（如 `waited_minutes`、`cache_control`）。

### Step 3｜打包 Android 正式签名（Release）+ 覆盖升级（Debug）双 APK
在 `frontend/` 目录依次执行：
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-android-release.ps1 -BuildType release
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-android-release.ps1 -BuildType debug
```
- 核对产出：
  - `frontend/release/雪落无声_0.6.0_Android_release.apk`
  - `frontend/release/雪落无声_0.6.0_Android_debug.apk`
- 核对两份 APK 的签名与内置资产：
  1. 用 `C:\Android\Sdk\build-tools\*\apksigner.bat verify --print-certs` 验证两份 APK 均通过 v1+v2 签名，且 Release 签名为 `CN=XueLuoWuSheng`；
  2. 核对 `frontend/android/app/build.gradle` 已自动同步为 `versionName "0.6.0"` 与 `versionCode 600`；
  3. 核对 APK zip 内部包含：`assets/public/android-engine.mjs`（最新引擎）、`assets/public/builtin-model.local.json`（v2 多内置线路）、`assets/public/xueluo-story/` 3 份 `v20.0` 原稿、11 张背景 WebP、10 轨 OGG 音效。

### Step 4｜打完整发布与源码总包 ZIP & 清理旧 `0.5.0` 产物
1. 先回填 `CHANGELOG.md` 中 `v0.6.0` 的真实产物体积与签名校验记录；
2. 在仓库根目录执行：
   ```powershell
   python .\frontend\scripts\build-all-in-one-zip.py
   ```
   确认输出 `INTEGRITY_TESTZIP: OK (0 corrupt files, 0 leaks in 03_完整项目源码与原稿/)`，产出 `雪落无声_v0.6.0_完整发布与源码包.zip`；
3. 清理已被取代的 `0.5.0` 产物（仅限 `frontend/release/雪落无声_0.5.0_*` 与根目录 `雪落无声_v0.5.0_完整发布与源码包.zip`，**不动任何 `0.3.1` 文件**）。

### Step 5｜离线轻量复检（严禁调真实付费 API）、提交、打标 `v0.6.0` 并推送 GitHub
1. **严禁发起任何真实在线模型请求**（四条内置线路已全部完成真机连通与抽样，不额外消耗任何额度）；仅在本地跑快速离线校验（全部 0 退出）：
   ```powershell
   npm.cmd run check:fixtures
   npm.cmd run typecheck
   npx.cmd vitest run tests/contracts tests/narrative/writer.test.ts tests/scenarios/playtest-r20.test.ts
   ```
   并在 `frontend/` 跑：
   ```powershell
   npm.cmd run typecheck
   npm.cmd run check:public-boundary
   ```
2. 执行精确 `git status` 检查，逐项暂存应提交文件（**严禁暂存** `.github/`、`.codex-attachments/`、`frontend/.env.builtin.local`、`builtin-model.local.json`、`frontend/.android-release/`、`*.exe`、`*.apk`、`*.zip`）；
3. 校验 `git diff --cached` 确认零密钥/零私钥泄漏后提交：
   - Commit 信息涵盖 `v0.6.0` 核心变更；
   - 打轻量或附注标签 `v0.6.0`；
   - 推送：`git push origin main --follow-tags`。

---

## 三、交付回报格式
完成后向用户简明汇报：
1. 三份成品路径与体积（Windows EXE、Android Release/Debug 双 APK、完整总包 ZIP）及 `apksigner` / `versionCode=600` / `testzip` 校验结果；
2. Git 提交哈希、`v0.6.0` tag 与远程推送状态；
3. 门禁结果（`37 files / 530 tests` + 前端 `typecheck` & `check:public-boundary`）。
