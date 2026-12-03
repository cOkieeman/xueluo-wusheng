# Codex 本地引擎与契约对齐交接单（Local-First v0.2）

制定日期：2026-12-02｜故事基线：《哀鸿·雪落无声》v19.0｜状态：正式生效（取代旧 v0.1 远端 FastAPI 方案）。

---

## 0. 架构总览（必读：为什么改成 Local-First TypeScript 引擎）

用户已最终确认产品形态为 **「像《妹居》一样：玩家安装独立 Android APK（或 PC 客户端），本地填入自己的大模型 API 地址与 Key 即可离线存档、直接开玩，不依赖自建 Python 后端服务器」**。

因此对原 `docs/tasks/` 做且仅做**部署拓扑与实现语言升级**：
- **取消**：Python FastAPI 远端服务器、服务端多用户登录鉴权、远端 SSE 推送服务、多进程分布式 worker。
- **升级为**：Codex 使用 **严格 TypeScript（`strict: true` + Zod + Vitest）** 构建一套**无 UI、无服务器依赖的本地核心引擎**（`packages/contracts/` + `packages/engine/`），直接嵌入前端的 **Capacitor Android APK** 与 **PC 桌面壳** 中运行。
- **完全保留且严格执行**：原 `docs/tasks/` 中的全部业务规则与防御要求——唯一事件 reducer、本地 SQLite 原子提交、独立骰值短事务、双版本乐观锁（`state_version` + `session_revision`）、幂等 `operation_id`、生成任务取消与提交竞态保护、`00§5.1` 偷听教学 `tutorial_scripted` 特例、分支与回溯、整局 CG 曝光、可见性/身份防泄漏边界、完整存档包导入导出、S01–S04 场景与 R01–R28 验收矩阵。

---

## 1. Monorepo 目录分工（零冲突边界）

- **Codex 负责**：
  - `packages/contracts/`（C 组：公共与内部契约、Zod Schema、S01–S04 夹具、公开边界负向检查）
  - `packages/engine/`（D 组存储迁移、B 组领域与运行时、N 组原稿索引与本地直连模型适配）
  - `tests/`（Q 组契约/确定性联调/故障注入测试）
- **前端组（不碰上述目录）负责**：
  - `frontend/`（React + TS + Vite + Capacitor Android APK + PC 宽屏壳 + 设计系统 + 演出调度 + 模型 API 配置页）

---

## 2. 平台驱动注入端口（确保一套引擎通吃 Node 测试 / PC / Android APK）

`packages/engine` 内部核心模块**禁止**直接 `import` 绑定死某个平台的 SQLite 或网络库，而是接收 4 个薄端口接口（由 C 组在 `packages/contracts/src/ports.ts` 或 `packages/engine/src/ports.ts` 定义）：

1. **`SqliteDriver`**
   - `exec(sql: string): Promise<void>`
   - `run(sql: string, params?: unknown[]): Promise<{ changes: number; lastInsertRowid?: number | string }>`
   - `query<T>(sql: string, params?: unknown[]): Promise<T[]>`
   - `transaction<T>(fn: (tx: SqliteTx) => Promise<T>): Promise<T>`（支持真 SQLite 事务回滚，用于原子提交与故障注入测试）
   - *Codex 在 Node/Vitest 测试中请用真实 SQLite 实现（如 Node 22 内置 `node:sqlite` 或 `better-sqlite3`，绝不用纯内存 Map 冒充 SQLite 验收）；Android APK 侧将由前端注入 `@capacitor-community/sqlite` 适配器。*
2. **`HttpTransport`**
   - `request(req: { url: string; method: string; headers: Record<string, string>; body?: string; timeoutMs?: number; signal?: AbortSignal }): Promise<{ status: number; headers: Record<string, string>; text: string }>`
   - *Android APK 侧将注入 Capacitor 原生 HTTP 插件彻底绕开 WebView CORS 跨域限制，让玩家可直连任意 OpenAI 兼容 / Gemini / Anthropic / 中转 API。*
3. **`SecretStore`**
   - `get(key: string): Promise<string | null>` / `set(key: string, value: string): Promise<void>` / `delete(key: string): Promise<void>`
   - *仅存玩家 API Key；绝不写入 SQLite 故事表、存档备份包、小说导出或错误日志。*
4. **`StorySourceLoader`**
   - 只读读取 `v19.0` 原稿构建产物或索引数据，支持 Node 测试直接从 `哀鸿·雪落无声_v19.0/` 只读加载，以及移动端打包进只读只供引擎读取的内容索引。

---

## 3. UI ↔ 本地引擎唯一接口：`GameRuntimePort`（`packages/contracts/src/public.ts`）

前端不直接操作 SQLite，也不直接调大模型，所有交互只通过 `GameRuntimePort`（未来若要切远程私有服，前端只需换 `HttpRuntimeAdapter`）：

```ts
export interface GameRuntimePort {
  // 1. 局与历史查询（仅公开投影）
  listCampaigns(): Promise<CampaignSummary[]>;
  createCampaign(req: CreateCampaignRequest): Promise<PlayerSnapshot>;
  getPlayerState(campaignId: string): Promise<PlayerSnapshot>;
  getHistory(campaignId: string, branchId: string, cursor?: string, limit?: number): Promise<HistoryPage>;
  getTurn(campaignId: string, turnId: string): Promise<TurnDetail>;
  listBranches(campaignId: string): Promise<BranchSummary[]>;

  // 2. 幂等命令执行（含双版本乐观锁）
  submitCommand(campaignId: string, cmd: PlayerCommand): Promise<CommandResult>;
  subscribeEvents(campaignId: string, afterCursor: number, onEvent: (ev: StreamEvent) => void): () => void;

  // 3. 展示回执与设备阅读游标（不推进故事时间、不递增故事版本）
  recordCgExposure(campaignId: string, req: CgExposureReceipt): Promise<{ recorded: boolean }>;
  saveReadingCursor(campaignId: string, deviceId: string, cursor: ReadingCursor): Promise<void>;

  // 4. 存档备份与纯公开小说导出（Local-First 刚需）
  exportSaveArchive(campaignId: string): Promise<SaveArchiveBundle>; // 含版本与校验和，不含 API Key
  importSaveArchive(bundle: SaveArchiveBundle): Promise<ImportReport>; // 隔离校验后导入，不覆盖现局
  exportNovelMarkdown(campaignId: string, branchId: string): Promise<string>; // 仅公开正文，零私记

  // 5. 本地模型配置（BYOK，像《妹居》一样本地直连）
  getModelConfig(): Promise<PublicModelConfig>; // 返回脱敏状态 has_api_key，不回传明文 Key 给日志
  saveModelConfig(config: SaveModelConfigInput): Promise<PublicModelConfig>; // Key 进 SecretStore
  testModelConnection(override?: SaveModelConfigInput): Promise<ConnectionTestResult>;
}
```

---

## 4. 核心标识、枚举与数据结构（与前端已对齐）

### 4.1 统一 12 标识
`campaign_id`、`branch_id`、`turn_id`、`candidate_id`、`decision_id`、`operation_id`、`generation_attempt_id`、`state_version`、`session_revision`、`block_id`、`cue_id`、`asset_id`。

### 4.2 四类正交状态枚举
- **`TurnPhase`**：`accepted` | `generating` | `needs_character_setup` | `awaiting_decision_confirmation` | `decision_locked_pending_narration` | `committed` | `failed` | `stopped`
- **`JobStatus`**：`queued` | `running` | `succeeded` | `failed` | `cancelled` | `needs_recovery`
- **`DecisionStatus`**：`proposed` | `confirmed` | `awaiting_player_roll` | `rolled_locked` | `resolved` | `cancelled_before_confirm`
- **`ResponsePointType`**：`free_action` | `npc_question_pending` | `decision_confirmation` | `continue_allowed` | `ended_or_epilogue`

### 4.3 `PlayerCommand.command_type`
- G1 必需：`confirm_intro`、`skip_intro`、`select_specialty`、`player_action`、`ooc_question`、`confirm_decision_gm_roll`、`submit_player_roll`、`cancel_decision`、`stop_generation`、`continue_narration`、`regenerate_latest`、`adopt_candidate`、`backtrack_to_turn`、`activate_branch`。
- G2 预留（G1 返回 `UNSUPPORTED_OPERATION`）：`fast_forward`、`edit_fact`、`revise_expression`。

### 4.4 `StoryBlock`（连续小说流，绝非聊天气泡）
- `block_id`, `turn_id`, `candidate_id`, `seq`
- `kind`: `"intro_fixed" | "scene_break" | "narration" | "dialogue" | "player_action" | "ooc_question" | "ooc_answer" | "decision_proposal" | "decision_result" | "system_notice" | "ending"`
- `text`: 纯文本（无 HTML/CSS/脚本）
- `speaker?`: `{ display_name: string; speaker_id?: string; identity_confirmed: boolean }`（未知声源时 `identity_confirmed: false`，不得透出真实姓名或关联 ID）
- `scene_meta?`: `{ lunar_date: string; time_of_day: string; location_label: string }`

### 4.5 `PendingDecision`（判定与 `00§5.1` 教学例外）
- `decision_id`, `turn_id`, `status: DecisionStatus`, `action_summary`, `difficulty_dc`, `specialty_key` (`"writing" | "social" | "physique" | "cunning" | null`), `bonus` (`0 | 2`), `success_stakes`, `failure_stakes`, `allow_gm_roll`, `allow_player_self_roll`, `rule_ref`
- `roll_source`: `null | "standard_random" | "player_self_report" | "tutorial_scripted"`
- `raw_roll`, `total`, `succeeded`（**确认前必须全为 `null`**）
- `source_disclosure?`: 当 `roll_source === "tutorial_scripted"` 时如实返回公开说明，不得宣称均匀随机。

### 4.6 `PresentationCue`（演出与可见性硬约束）
- `cue_id`, `campaign_id`, `branch_id`, `turn_id`, `state_version`, `anchor_block_id`
- `channel`: `"background" | "character_stage" | "cg" | "bgm" | "ambience" | "sfx"`
- `action`: `"show" | "update" | "hide" | "play" | "stop"`
- `asset_id`: 稳定中性资源 ID
- `visibility_mode`: `"face_to_face" | "behind_wall" | "offstage" | "unknown_voice"`（非 `face_to_face` 时严禁下发 `character_stage` 脸部差分！）
- `timing`: `"on_block_visible" | "on_turn_end"`（正式 CG 一律 `on_turn_end`）
- `once_per_campaign`: `boolean`
- `media_meta`: `{ width: number; height: number; orientation: "landscape" | "portrait"; focal_x?: number; focal_y?: number; label_hidden?: boolean }`

### 4.7 统一错误码
`STATE_CONFLICT`、`TURN_IN_PROGRESS`、`DECISION_ALREADY_RESOLVED`、`INVALID_PROPOSAL`、`GENERATION_FAILED`、`FORBIDDEN`、`UNSUPPORTED_OPERATION`、`IDEMPOTENCY_PAYLOAD_MISMATCH`、`MODEL_NOT_CONFIGURED`、`MODEL_NETWORK_ERROR`。

---

## 5. 临时 Demo 资源 ID 清单（供 S01–S03 夹具与 N03 演出建议对齐）

- **背景**：`bg_yongding_gate_dusk`（永定门外）、`bg_courtyard_interior_quiet`（偏院室内/门边）、`bg_courtyard_outer_wall`（偏院外·隔墙/门外）
- **林翩翩临时立绘差分（15 张统一 `967×2160`）**：`char_pianpian_exp_01`（通常）~ `char_pianpian_exp_15`（自嘲）
  - **S02 首轮白名单建议**：`01通常 / 03惊愕 / 06疲惫 / 07莞尔一笑 / 08苦笑 / 09微笑 / 10担忧 / 11无奈 / 14委屈 / 15自嘲`（暂不向 S02 开放 `02媚笑 / 04娇羞 / 05斜瞟 / 12讥笑 / 13笑出眼角泪花`）。
- **正式 CG（v19.0 原件）**：`cg_01` ~ `cg_07`（横图：01/04/05/07；竖图：02/03/06；`label_hidden: true`）。

---

## 6. Codex 推进波次建议

1. **W0（先冻结）**：初始化 `packages/contracts/`（TypeScript + Zod + S01–S04 公开/内部夹具 + 负向私记隔离检查脚本）。
2. **W1（引擎核心）**：实现 `packages/engine/` 的 D（真实 SQLite 迁移与事务仓储）+ B（唯一事件 reducer、骰子规则与教学例外、任务取消与双版本 CAS、公开投影器）+ N（`v19.0` 原稿只读索引、固定提案适配器 + OpenAI 兼容/Gemini 本地直连模型适配器）。
3. **W2（确定性联调与交接）**：跑通真实 SQLite + 真实运行时 + 固定提案的 S01–S04 与故障注入 Vitest 全套断言，向前端导出可直接 import 的 `@xueluo/contracts` 与 `@xueluo/engine`！
