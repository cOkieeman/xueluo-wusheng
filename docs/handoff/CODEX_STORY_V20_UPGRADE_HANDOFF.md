# Codex 剧本基线升级交接单：《哀鸿·雪落无声》v19.0 → v20.0

制定日期：2026-12-04｜目标故事基线：`哀鸿·雪落无声_v20.0`（原稿只读目录，严禁修改或写入任何副产物）
状态：**已完成全链路升级与验收（2026-12-04 · 经用户授权方案 B 一次性执行并完整留档）**
分工边界：严格记录每处改动文件与验收命令，便于 Codex 后续继续开发 `packages/` 与 `tests/` 时零冲突衔接。

---

## 1. v20.0 原稿结构差异与核验清单（已实地校验）

### 1.1 文件清单与 SHA-256（`哀鸿·雪落无声_v20.0/`）

| 相对路径 | 字节数 | SHA-256 | 与 v19.0 差异 |
| --- | ---: | --- | --- |
| `00_开团与主持手册.md` | `169117` | `139071a3e320413ca1febd5d3a3b5a71b5dee72657832681bc670323d5f389b7` | 更新规则并**迁入 `#cg` 附录**（`L1846`） |
| `01_人物.md` | `101861` | `26e7f2479519a07ebb1343556747269415a634d8ddf37b49e5dcaf0a51e8f9ef` | **原 `01_人物与CG.md` 改名**；迁出 `#cg`；大幅扩展 Reflection（新增 12 个锚点、R4/R5 合并为 R4.1–R4.4、新增 R6） |
| `02_原作文本.md` | `7146449` | `e14915d0e263ce80f50800ffbe81dd2e97daac95ba79760be9bcef5cb20b58e2` | **仅第 1 行标题版本号** `v19.0` → `v20.0`（其余 117,621 条目字节未变） |
| `CG/01.png` | `2843206` | `e482b8b2ced8ae3b9e44e53aac860ca62d2fd893b38d127d88f8b8b62c935c7d` | 100% 未变 |
| `CG/02.png` | `2824588` | `b28c1b2616ffa667afd0d068b2082f90c5648eb51d5f170104f842d0eb66cfd3` | 100% 未变 |
| `CG/03.png` | `2596057` | `e131e1ff5c9214e9f0b45933934a7d4029cfd4b8b5069ce0f796387fa38d9a9f` | 100% 未变 |
| `CG/04.png` | `3161127` | `be8b93011266b6cf219f9a5db38096688fb38a9cbf2d4ebf554f7bf4d63a72a3` | 100% 未变 |
| `CG/05.png` | `2291812` | `95b09d3bbc7c9b06895bb79863dc65879e28d8c2f0f9f0f5c581eaa43f8db4e6` | 100% 未变 |
| `CG/06.png` | `3328758` | `71cab91250dad45ac8f942f60409b661088c6b3be631373b762e05467402d149` | 100% 未变 |
| `CG/07.png` | `3677298` | `5ca7683627a4b1839c013576e9348c936b0de850d715354eca31227071c193af` | 100% 未变 |

- 按 `SqliteRepository.initialize()` 既有清单算法计算的 **`v20.0 contentHash`**：
  - `516762253a4c8d81a4300522da0f3ec303c20a296184ba6de0446d9067a56ec6`
  - （参考：旧 `v19.0 contentHash` 为 `4290b18ea5388a0f5a2d717261a136cd70ce16f9241ddf19c93b2fe7f32616b7`）

### 1.2 已确认未变的关键基线（零 UI / 零协议破坏）

- `#fixed-intro` 13 行 `>` 引用导语：**与 v19.0 逐字一致**。
- `2.1 三项专长与加值`、`2.2 一颗骰子，两种结果`、`2.5 命运骰`、`5.1 永定门外`、`第一段 队伍里`：**与 v19.0 一致**。
- `#cg` 附录正文与 7 张 PNG 原图：**正文逐字一致、图片字节一致**（仅从 `01_人物与CG.md` 迁移至 `00_开团与主持手册.md#cg`）。
- 引擎现有全部 45 个 `00_开团与主持手册.md` 章节标题在 v20.0 中**全部存在、零缺失**（仅 `第三段 偷听教学` 行号从 `L845` 变为 `L855`）。

### 1.3 破坏性结构变更（不修改引擎将直接报错）

1. **文件改名**：`01_人物与CG.md` → `01_人物.md`（不改会直接抛出 `STORY_SOURCE_UNAVAILABLE`）。
2. **`#cg` 迁回手册**：`#cg` 现位于 `00_开团与主持手册.md` `L1846`，不再位于人物文件（不改会抛出 `STORY_SECTION_NOT_FOUND`）。
3. **4 个被 `narrative/index.ts` 硬编码的 Reflection 标题已改名**（不改会在进入偏院/当面交互时抛出 `STORY_SECTION_NOT_FOUND`）：
   - `八 接续实际对话与保存变化` → **`九 接续实际对话与保存变化`**（新锚点 `#ref-continuity`）
   - `五 R2 知宥表明自己如今喜欢她` → **`五 R2 知宥说，如今他喜欢我`**（新锚点 `#ref-r2`）
   - `六 R3 自己还要不要执行原计划` → **`六 R3 我还要不要继续原来的计划`**（新锚点 `#ref-r3`）
   - `七 R4 自己还要不要爱自己的生命` → **`七 R4 与 R5 合并　我还想怎样活，要不要同知宥走？`**（新锚点 `#ref-r4`，下设 `#ref-r41`~`#ref-r44`；注意标题中含有全角空格 `\u3000`）
4. **新增 Reflection 章节与稳定锚点**（`01_人物.md`）：
   - `#reflection`（`L6`）、`#ref-r1`（`L100`）、`#ref-r2`（`L136`）、`#ref-r3`（`L250`）、`#ref-r4`（`L290`）、`#ref-r41`（`L307`）、`#ref-r42`（`L401`）、`#ref-r43`（`L457`）、`#ref-r44`（`L497`）、`#ref-r6`（`L507`，`## 八 R6　我究竟要做成什么，才值得被人看重？`）、`#ref-continuity`（`L525`）、`#ref-vitality`（`L541`）、`#ref-reconcile`（`L549`，原第十节顺延为第十一节）、`#npc`（`L578`）、`#lin`（`L809`）。
   - 已确认所有 `<a id="..."></a>` 与标题之间仅有空行，现有 `indexChapters()` 可直接绑定全部锚点。
5. **正文规则增补要点**（供 N 组检索与提示词同步参考）：
   - `§2.2 先说该不该掷`：明确与翩翩谈心事/R3 是否被说动由实际对话内容决定，不以普通骰代劳。
   - `§2.5 什么时候掷` & `§3.8`：区分翩翩主观估量生机（开局两三成、D＋8 不到半成，用于 Reflection 扮演）与客观命运骰条件。
   - `§3.4` / `§3.7` / `§4.2` / `§5.9` / `§7.2` / `§7.4` / `§8.1`：围绕 R4.1（行动前劝止与痛哭答应「我跟你走」）、R4.2（行动后病中等待病讯）、R4.3（得知多铎病讯、看守未收紧）、R4.4（D＋8 门规收紧立刻察觉被查）及 R6（自我价值与被敬重）补齐了各时段心境与结团尾声衔接。

---

## 2. Codex 必改模块与精确清单

### 2.1 C 组：`packages/contracts/`
- [x] `packages/contracts/src/public.ts`
  - 将 `export const STORY_VERSION = "v20.0";`（保持公开契约字段与结构兼容，不破坏前端既有 `GameRuntimePort` 调用签名）。
- [x] `packages/contracts/src/fixtures/public.json` & `internal.json`
  - 更新全部夹具中的 `"story_version": "v20.0"`。
- [x] 运行 `npm run check:fixtures` 确认零公开边界泄漏。

### 2.2 N 组：`packages/engine/src/retrieval/` & `packages/engine/src/narrative/`
- [x] `packages/engine/src/retrieval/manifest.ts`
  - `storyVersion = "v20.0" as const`
  - `charactersPath = "01_人物.md"`
  - 更新 `sourceInventory` 中 `00_开团与主持手册.md`、`01_人物.md`、`02_原作文本.md` 的 `size` 与 `sha256`（见 §1.1）。
  - 将 `ruleSources.cg` 的 `path` 从 `charactersPath` 改为 **`manualPath`**（`{ path: manualPath, anchor: "cg", kind: "conditional_event" }`）。
- [x] `packages/engine/src/narrative/index.ts`
  - 人物章节改用稳定锚点（避免后续标题措辞微调再次失效）：
    - `await chapter(charactersPath, "ref-continuity");`（取代旧 `"八 接续实际对话与保存变化"`）
    - `R1` → `"ref-r1"`、`R2` → `"ref-r2"`、`R3` → `"ref-r3"`
    - `R4 / R5` → 加载 `"ref-r4"` 导览，并按当前故事进度/输入按需加载对应子节 **`ref-r41` / `ref-r42` / `ref-r43` / `ref-r44`**（注意：整个 `ref-r4` 篇幅极长，不可仅靠 `max = 1800` 硬截断，分阶段拉取子锚点可保证关键时段指引完整进入上下文）
    - 新增 **`ref-r6`** 检索触发（涉及「配得上 / 敬重 / 看轻 / 做成大事 / 值得 / 后悔 / 为什么非得是你」或已得知多铎病讯/收手后的自我评价场景）
    - 尾声和解阶段（`ctx.state.ending?.phase === "reconciliation"`）加载 **`ref-reconcile`**（第十一节「融化坚冰与和解」）。
  - CG 索引改为读取 `manualPath`：
    - `const source = await index.section(manualPath, "cg");`
    - `excerpts.push({ ref: manualPath + "#" + kind, text: row, truncated: false });`
  - 更新 `canonicalSource()`（约 L239）：兼容 `R1`–`R6`、`R4.1`–`R4.4`、全角空格 `\u3000` 及 `#ref-*` 锚点别名，以及 `00#CG01` 等手册侧 CG 别名。
- [x] `packages/engine/src/retrieval/scene-chapters.ts`
  - 更新注释为 `v20.0`；按需评估是否将 `6.3 关键交谈怎样继续` 纳入关键心事交谈场景检索。

### 2.3 D 组 & B 组：`packages/engine/migrations/`、`packages/engine/src/storage/`、`packages/engine/src/runtime/`
> **核心要求：老用户（已安装 v0.3.1 的 PC/Android 本地数据库）升级到 v20.0 后必须平滑启动，严禁直接抛出 `Story content version mismatch` 或 `CHECK constraint failed`！**

- [x] 新增 **`packages/engine/migrations/005-story-v20.ts`**：
  - 现行 `migration001` 在 `xl_campaigns` 上写了 `CHECK(json_extract(payload,'$.story_version') IS 'v19.0')`。
  - 在 `migration005` 中安全重建 `xl_campaigns`（注意 SQLite 外键与既有触发器 `xl_campaign_revision` 必须一并恢复），将 `CHECK` 更新为 `'v20.0'`，并依原稿 `§4 旧局接续` 将既有 `'v19.0'` 局记录升级标记为 `'v20.0'`（同步升级 `xl_operations` 缓存的旧快照中的 `story_version`，防止读取幂等结果时触碰 `PlayerSnapshotSchema` 的 `z.literal("v20.0")`）。
  - 在 `xl_story_releases` 中写入 `('v20.0', v20ContentHash)`。
- [x] `packages/engine/src/storage/index.ts`
  - 将允许的迁移版本上限从 `4` 升至 `5`，在 `versions.length < 5` 时执行 `migration005`；同时确保**全新空库**初始化时也一次走完 1→5 并使 `contentHash()` 匹配 `v20.0` 清单。
- [x] `packages/engine/src/storage/records.ts`（L40）& `packages/engine/src/storage/transaction.ts`（L60）
  - 消除硬编码 `"v19.0"`，统一引用 `storyVersion`（`"v20.0"`）。
- [x] `packages/engine/src/runtime/save-archive.ts`（L8）
  - 新导出存档使用 `associatedData = encoder.encode("xueluo/full-save/v1/" + STORY_VERSION)`（即 `v20.0`）。
  - **推荐兼容旧存档导入**：若导入的 `SaveArchiveBundle` 标记为 `"v19.0"`，使用旧 AAD `"xueluo/full-save/v1/v19.0"` 校验解密，核验其 `content_hash` 属于已知 `v19.0` 发布哈希后，自动按旧局接续将 `campaign.story_version` 与 `operations` 升级为 `"v20.0"` 后导入；非法的未知哈希仍严格拒绝。

### 2.4 Q 组：`tests/`
- [x] 更新指向 `哀鸿·雪落无声_v19.0` 与 `"v19.0"` 的测试文件：`tests/support/game.ts`、`tests/narrative/sources.test.ts`、`tests/narrative/g2-illustrations.test.ts`、`tests/narrative/providers.test.ts`、`tests/narrative/provider-response-events.test.ts`、`tests/narrative/writer.test.ts`、`tests/contracts/public-boundary.test.ts`、`tests/storage/story-repository.test.ts`、`tests/rules/fate-roll.test.ts`。
- [x] 同步 `tests/narrative/sources.test.ts` 中 `第三段 偷听教学` 新行号（`855`）、新 Reflection 锚点（含 `R4.1–R4.4`、`R6`、`ref-reconcile`）与 `manualPath#cg` 断言。
- [x] 新增回归测试：
  1. **既有 v19.0 SQLite 数据库**打开后自动执行 `migration005`，原有局、分支、历史记录、已曝光 CG 全部可读可续玩；
  2. （若实现旧存档兼容）v19.0 导出存档包可被 v20.0 正常解密导入并续玩；
  3. 公开边界负向测试仍 100% 通过（绝不向公开投影泄漏 `R6` / `R4.1–R4.4` / `#cg` 私读内容）。
- [x] 运行并记录三项验收命令全部 0 退出码：
  - `npm run check:fixtures`
  - `npm run typecheck`
  - `npm test`

---

## 3. 前端组对齐清单（待 Codex 完成后由前端组执行，Codex 请勿改动）

Codex 交付并通过测试后，前端组将立即完成以下对齐并发布新版本（预计 `v0.4.0`）：
1. 路径切换至 `哀鸿·雪落无声_v20.0`：
   - `frontend/electron/main.mjs`
   - `frontend/electron-builder.json`
   - `frontend/server/localEnginePlugin.ts`
   - `frontend/scripts/stage-android-story.mjs`
2. 文案与夹具同步：
   - `frontend/src/settings/SettingsView.tsx`（页脚 `故事基线` 优先动态显示当前运行时 `story_version`，兜底 `v20.0`）
   - `frontend/src/api/mockAdapter.ts`、`frontend/src/api/mockFixtures.ts`、`frontend/public/media/v0.1/manifest.demo.json`
3. 引擎重打与三端打包交付：
   - 重打 `frontend/dist-electron/engine.mjs` 与 `frontend/dist/android-engine.mjs`
   - 更新 `frontend/package.json` 版本号与 `CHANGELOG.md`
   - 回归验证既有 v19.0 本地 SQLite 存档升级、PC EXE 便携版、Android APK 与完整源码发布包并推送 GitHub 标签。

---

## 4. 执行与验收台账（2026-12-04 · `v0.4.0` 全链路交付记录）

### 4.1 实际变更文件全清单
- **契约与夹具（`packages/contracts/`）**
  - `packages/contracts/src/public.ts`：`STORY_VERSION = "v20.0"`，新增 `LEGACY_STORY_VERSIONS = ["v19.0"]`，`SaveArchiveBundleSchema` 兼容导入 `"v19.0"`。
  - `packages/contracts/src/fixtures/internal.json` & `public.json`：`story_version` 升至 `"v20.0"`，`"01§CG"` 更新为 `"00§CG"`，并经官方脚本重新生成校验。
- **引擎检索、叙事与存储迁移（`packages/engine/`）**
  - `packages/engine/migrations/005-story-v20.ts`（新增）：在 `PRAGMA foreign_keys = OFF` 下安全重建 `xl_campaigns`（不改名旧表以保全全部子表外键）、将 `CHECK` 与存量 `v19.0` 局头及 `xl_operations` 缓存快照升级为 `'v20.0'`，恢复 `xl_campaign_revision` 触发器与 `xl_latest_campaign` 索引，并在提交前跑 `PRAGMA foreign_key_check`。
  - `packages/engine/src/retrieval/manifest.ts`：`storyVersion = "v20.0"`，`charactersPath = "01_人物.md"`，更新 10 文件字节数与 SHA-256，保留 `legacyStoryReleases["v19.0"]`，`ruleSources.cg` 迁回 `manualPath`。
  - `packages/engine/src/retrieval/scene-chapters.ts`：同步 `v20.0` 基线注释。
  - `packages/engine/src/narrative/index.ts`：改用稳定锚点（`ref-continuity`、`ref-r1`–`ref-r3`、`ref-r4`），按当前日历/里程碑分阶段拉取 `ref-r41` / `ref-r42` / `ref-r43` / `ref-r44`，新增 `ref-r6` 与结团 `ref-reconcile` 检索；`#cg` 改查 `manualPath`；`canonicalSource()` 兼容 `R1`–`R6`、`R4.1`–`R4.4` 与全角空格 `\u3000`。
  - `packages/engine/src/storage/index.ts`、`records.ts`、`transaction.ts`：升级迁移版本至 5，消除 `"v19.0"` 硬编码，支持合法 `v19.0` 存档包升级导入并拒绝篡改哈希。
  - `packages/engine/src/runtime/save-archive.ts`：动态按 `story_version` 计算 AES-GCM AAD（新导出使用 `xueluo/full-save/v1/v20.0`，兼容解密导入 `v19.0` 备份包）。
  - `packages/engine/README.md`：更新故事基线说明至 `v20.0`。
- **测试套件（`tests/`）**
  - 新增 `tests/storage/story-v20-migration.test.ts`（3 项）：覆盖真实磁盘 `v19.0` SQLite 数据库升级至 `v20.0`、伪造 `v19.0` 哈希拒绝、以及合法/伪造 `v19.0` 加密备份包导入。
  - 更新 `tests/narrative/sources.test.ts`（同步 `v20.0`、`第三段 偷听教学` 行号 `855`、`manualPath#cg` 并新增 `R4.1–R4.4 / R6 / ref-reconcile` 分阶段检索测试）及 `tests/support/game.ts`、`tests/contracts/public-boundary.test.ts`、`tests/narrative/g2-illustrations.test.ts`、`tests/narrative/provider-response-events.test.ts`、`tests/narrative/providers.test.ts`、`tests/narrative/writer.test.ts`、`tests/rules/fate-roll.test.ts`、`tests/storage/story-repository.test.ts`、`tests/VERIFICATION.md`。
- **前端与打包（`frontend/`、`scripts/`、根文档）**
  - `frontend/package.json` 升版至 `0.4.0`；默认原稿路径全面切至 `哀鸿·雪落无声_v20.0`（`electron/main.mjs`、`electron-builder.json`、`server/localEnginePlugin.ts`、`scripts/stage-android-story.mjs`、`scripts/sync-demo-assets.mjs`）；同步 `SettingsView.tsx`、`mockAdapter.ts`、`mockFixtures.ts`、`localEngineAdapter.ts`、`CharacterStage.tsx`、`manifest.demo.json`、`README.md`、`AGENTS.md`、`CHANGELOG.md`。

### 4.2 实跑验收结果
- 根目录：`npm run check:fixtures`（0）、`npm run typecheck`（0）、`npm test`（**36 files / 455 tests passed**）。
- 前端：`npm run typecheck`（0）、`npm run check:public-boundary`（0 leaks）、`npm run pack:win`（`雪落无声_0.4.0_绿色便携版.exe` + 引擎冒烟通过）、`build-android-release.ps1`（`雪落无声_0.4.0_Android_debug.apk`，`versionCode=400`，`apksigner` v1+v2 通过，APK 内 3 份 `v20.0` 原稿 SHA-256 100% 匹配）。

---

## 5. `v0.5.0` 增补台账（2026-12-04 · P0–P3 叙事解放、双模型分流与真模型验收）

> 本节记录 `v0.5.0` 在 `packages/` 与 `tests/` 内的所有增量修改，均保持公开契约向后兼容，便于 Codex 后续衔接零冲突。

### 5.1 `packages/` 与 `tests/` 变更明细
- `packages/contracts/src/public.ts`：`StreamEventSchema` 新增可选 `stage?: "writing" | "extracting" | "repairing"`；`ModelSettingsSchema` / `SaveModelConfigInputSchema` 新增可选 `extractor_model`（支持 `null` 清除）。
- `packages/contracts/src/internal.ts`：导出 `GenerationStage`；`Narrator.propose` 新增可选第 4 参 `onStage?: (stage: GenerationStage) => void`。
- `packages/engine/src/providers/index.ts`：`normalize()` / `userInput()` / `generate(..., role: "writer" | "extractor" = "writer")` 支持可选双模型分流，未填写 `extractor_model` 时行为与原版完全一致。
- `packages/engine/src/narrative/index.ts`：解除 `v20.0` 全部 `ref-r1`–`ref-r6`、`ref-r41`–`ref-r44`、`ref-continuity`、`ref-reconcile` 与 `sceneChapters` 截断；新增注入 `三、气口：在哪里把这一轮交给玩家`、`6.3 关键交谈怎样继续`、`ref-vitality` 与 `01_人物.md#lin`（老林头运行附件，带 `loadedRefs` 去重）；滚动历史窗口由 `7,000` 扩至 `10,000` 字；接入 `onStage` 阶段回调与 `writer`/`extractor` 双模型路由。
- `packages/engine/src/narrative/writer.ts`：`知宥已知事实` 由 `24` 条扩至 `40` 条，新增零剧透 `establishedSummary(state)`（「前情纪要」）。
- `packages/engine/src/runtime/jobs.ts`：新增瞬时内存进度广播 `notifyStage(claim, stage)`（不写入 `xl_outbox`、不推进游标、不影响崩溃恢复与幂等重放）。
- `tests/narrative/sources.test.ts` & `tests/narrative/providers.test.ts`：新增零截断校验、`#lin`/`6.3`/`三、气口` 检索覆盖，以及双模型分流与 `onStage` 回调回归测试。

### 5.2 验收结果
- 根目录：`npm run check:fixtures`（0）、`npm run typecheck`（0）、`npm test`（**36 files / 456 tests passed**）。
- 真模型（`glm-4.7`）实跑 3 段 `v20.0` 场景（永定门外教学、S02 偏院 R1/R2/R4/R6 + 气口、S03 隔墙未知声源 + 老林头 `#lin`）全部通过，完整验收细节见 [tests/VERIFICATION.md](../../tests/VERIFICATION.md)。


