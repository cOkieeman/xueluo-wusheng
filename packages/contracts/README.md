# 本地契约 0.3.0

`@xueluo/contracts` 与 `@xueluo/contracts/public` 提供公开类型及其 Zod 校验。界面使用 `@xueluo/contracts/fixtures` 回放公开的 S01–S04。`@xueluo/contracts/ports` 是宿主四个驱动的类型。主持提案、领域事件和私有剧情状态由引擎使用 `@xueluo/contracts/internal`。

公共夹具由内部夹具中的已批准投影生成。修改夹具后，在项目根目录运行 `node packages/contracts/scripts/generate-public-fixtures.mjs` 和 `npm run test:contracts`。绝对 ID 和预期快照为回放样例，执行真实场景时使用运行时返回的 ID 与版本。

本版本将操作 ID 限定在局内。分支事实变更递增 `state_version`，当前分支或游玩控制变更递增 `session_revision`。场外问答、阅读游标和 CG 回执各自保持对应的故事时间边界。

0.2.1 的 `PlayerSnapshot` 必含 `stage` 和 `seen_cg_asset_ids`。舞台给出当前实际地点的背景 ID、可见性以及最新正式候选获准的立绘 ID。素材空缺时对应 ID 为 `null`。已见 CG 取自整局实际展示回执，切换分支后仍保留。打开旧本地存档或导入旧备份时，引擎会补齐 0.2.0 缓存回执中的这两项。

0.3.0 增加本地存档管理。调用 `renameCampaign(campaignId, title)` 返回更新后的摘要，重名允许。传入空白标题会得到 `INVALID_INPUT`。调用 `deleteCampaign(campaignId)` 原子清理指定局的分支、回合、生成任务、展示回执和阅读进度，成功返回 `{ deleted: true }`，目标已不存在时返回 `{ deleted: false }`。

`listCampaigns()` 按摘要中的 `updated_at` 倒序返回。该值为 UTC ISO 时间，创建、导入、改名、回合与分支进展、首次 CG 展示和阅读位置变更都会刷新。只读查询、幂等重传、相同标题和相同阅读位置保留原时刻。旧库已有的游玩时间无法还原，迁移 003 以 `1970-01-01T00:00:00.000Z` 标记未知，相同时间按较晚插入者优先。存档列表时间独立于游戏内日期与判定。

`PlayerSnapshot.pending_fate` 和 `TurnDetail.pending_fate` 出现在需要处理命运骰的回合，含 `turn_id`、`decision_id`、引导文字和状态。宿主按 `allowed_commands` 提供代掷、自掷或报点操作。切回先前分支时，如果骰值已经锁定，`locked` 表示沿用该结果。结团当轮起，快照的 `ending` 提供公开结局与目前阶段。和解时从 `response_point.question` 读取等候玩家回答的问题，后日谈结束时阶段为 `finished`。

## 历史操作与快进

| 命令 | payload | 前端接入 |
| --- | --- | --- |
| `fast_forward` | `{minutes}` | 正整数分钟是本次等待的上限。用接收回执的回合 ID 查询，按实际提交的时地、正文和回应点显示。 |
| `edit_fact` | `{turn_id, text, block_id?}` | 省略块 ID 时优先重写这轮玩家行动。指定叙事或对白块时，引擎保留原行动和说话人，重新生成符合改写的候选。成功受理后切换至回执快照指定的新分支。 |
| `revise_expression` | `{turn_id, text, block_id?}` | 标点字形、空格和排版等可验证的同义修订保留块 ID，并递增会话版本。事实或语义可能改变时进入新分支。多段正文优先提供选中块的 ID。 |

每次命令均附最新快照的 `expected_state_version`、`expected_session_revision`、当前活动 `branch_id` 和幂等 `operation_id`。历史编辑的目标回合放在 **payload** 中。读 `CommandResult.snapshot.branch_id` 可辨别修订落在原分支还是已开新线。

## v0.2 交接补充

- 新增 `choose_player_self_roll`，让玩家选择自掷后在报点前退出或恢复。也可通过 `submit_player_roll` 直接回报点数。
- `getPlayerState` 支持可选的设备 ID 并返回该设备在当前路线的 `reading_cursor`。
- `exportSaveArchive` 和 `importSaveArchive` 接受可选的 `ArchiveOptions`。跨设备使用同一口令，包内只有密文业务数据。
- `SaveModelConfigInput` 的 `api_key` 只用于输入。模型配置返回 `has_api_key`。
- `SaveModelConfigInput` 和 `PublicModelConfig` 的 `timeout_seconds` 是可选的 15–180 秒整数。旧配置缺省为 45 秒，旧宿主保存时省略该字段会保留已设值。宿主可在保存与连接测试时传入该字段，显示时用返回值，缺省显示 45 秒。
- 生成失败和状态冲突返回固定的公开错误码。历史采用块 ID 作为翻页游标。附带版本和游标的本地通知提示界面查询当前正式状态。
