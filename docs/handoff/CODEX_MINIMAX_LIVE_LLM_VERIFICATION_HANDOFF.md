# Codex MiniMax-M4 真模型全量实跑与协议适配派单（`v0.6.0` 双内置发布闸门）

- **制定日期**：2026-12-05
- **前置基线**：
  - GLM-4.7 真模型 L1–L6 全量实跑已通过（详见 `docs/handoff/CODEX_LIVE_LLM_E2E_VERIFICATION_HANDOFF.md`）；
  - 当前测试基线：`37 files / 499 tests passed`，故事基线 `哀鸿·雪落无声_v20.0`（只读）；
  - 前端已升级支持双内置线路，并在本地 `frontend/.env.builtin.local` 配好第 2 条内置线路 `XUELUO_BUILTIN_2_*`（国内 MiniMax Anthropic 兼容端点 + `MiniMax-M4`）。
- **目标**：用**真实 MiniMax-M4（读取本机 `XUELUO_BUILTIN_2_*`）+ 真实磁盘 SQLite + `v20.0` 原稿**跑完与 GLM-4.7 同标准的全量实跑测试（M0 协议/连通性探针 + M1–M6 全部六组剧情场景），验证 MiniMax 在 Anthropic 协议解析、思考链隔离、`max_tokens` 预算、JSON 提取稳定性、中文古风文风防八股、长程记忆、时钟同步、CG 触发与防剧透上的实机表现；如发现 MiniMax 特有摩擦点，就地最小化修复并补齐确定性回归测试（确保不回退 GLM-4.7 与现有 499 项测试）。

---

## 一、凭据与安全红线（必须严格遵守）

1. **凭据读取方式**：从工作区已忽略文件 `frontend/.env.builtin.local` 中**仅在内存读取第 2 条内置变量**：
   - `XUELUO_BUILTIN_2_PROVIDER`（当前为 `anthropic`）
   - `XUELUO_BUILTIN_2_BASE_URL`（国内端点 `https://api.minimaxi.com/anthropic/v1`）
   - `XUELUO_BUILTIN_2_MODEL`（当前为 `MiniMax-M4`）
   - `XUELUO_BUILTIN_2_API_KEY`
   - `XUELUO_BUILTIN_2_TIMEOUT_SECONDS`（当前为 `90`）
2. **零泄密铁律**：
   - 严禁在终端输出、报错、测试报告、`tests/VERIFICATION.md`、本交接单或任何新文件中打印/写入 API Key；
   - 测试结束后清理临时脚本与临时 SQLite 数据库，严禁残留到仓库；
   - **严禁修改 `frontend/`、`哀鸿·雪落无声_v20.0/`、`哀鸿·雪落无声_v19.0/`**。

---

## 二、先做 5 处「去 AI 味」文风微调（`packages/engine/`，改完再跑真模型）

审阅上一轮 GLM-4.7 全部 28 轮正文抽样与 `packages/engine/src/narrative/writer.ts` 后，确认有 5 处明确可收口的「AI 味 / 引擎味」，请先在 `packages/engine/` 做最小精准调整（不破坏任何现有 499 项测试与公开契约）：

1. **去掉每轮机械报时开头（`writer.ts` L61）**：
   - 现状：`writer.ts` 硬写「以当前农历日期、时刻起笔」，导致 L5 连续 7 轮每段开头都在打日志时间戳（`顺治六年二月十一，掌灯时分。` → `掌灯已过。` → `夜深。` → `二月十二，清晨。`）。
   - 改为：**仅在跨日、跨越明显时段（如入夜/天亮/午后）或切换大场景时，将时间自然融进天色、灯火、街声等景物中；同一场景连续对话或紧接上一拍的行动，严禁在段首机械报出「顺治六年X月X日，XX」**（仍需保证涉及跨日/入睡/时段推进时交代清楚时辰变化，避免时钟失配）。

2. **清初快进正文去「阿拉伯数字分钟」（`writer.ts` L70 + `fast-forward-boundary.ts` / `narrative/index.ts`）**：
   - 现状：`writer.ts` 要求快进旁白写「约莫等了 40 分钟」，在 1649 年清初叙事里非常出戏。
   - 改为：**向后兼容原有 R24 测试**（已有测试若写「等了 3 分钟」仍照旧识别），同时在 `fast_forward` 场景下让 Writer 用自然古典时间表达写正文（如「片刻 / 一盏茶工夫 / 一刻来钟 / 两刻钟 / 半个时辰 / 一个时辰」），将精确数值与正文解耦——可选方案：
     - 方案 1（最稳）：`fast_forward` 的 Writer JSON 允许附带一个不进入公开 `blocks` 的可选整数字段（如 `waited_minutes`），正文只写自然古风时长，Extractor 与边界校验读取该字段（无该字段时回退兼容 `narratedMinutes`）；
     - 方案 2：`narratedMinutes` 兼容解析中文传统时长词并放宽对精确阿拉伯数字的硬要求。
   - 无论选哪种方案，确保实跑 `fast_forward` 正文不再出现「40分钟」「10分钟」等现代阿拉伯数字计时。

3. **压住高频 AI 习惯动作复读与人称漂移（`writer.ts`）**：
   - 实测 20 余轮里「拢袖 / 拢领」出现 7 次以上、「风吹鬓边碎发贴在颊上」跨轮复读，且早期批次偶发 1 例第二人称「你」漂移成第三人称「他」。
   - 在 `writer.ts` 系统约束中点明：**全文始终用第二人称「你」称呼方知宥（除他人对白里直呼「知宥」或「方公子」外，旁白严禁漂移为「他」）；避免跨轮反复套用同一小动作或同一景物句式（如反复写拢袖、拢领、风吹碎发贴颊、垂眼抿唇），优先用当下事务、物什、脚步与停顿带出人物状态**。

4. **软化 L4 翩翩谈「带她走」的现代审问/辩论腔（`writer.ts` L94–97）**：
   - 现状：L4 出现「一时心血来潮」「明晚你来不来，给我一句准话」「我倒想先问一句——是可怜我还是当真想明白了……」这类偏现代辩论/网文二选一逼答口吻。
   - 在 `discussingDeparture` 提示处收束为：**保持林翩翩疲惫、自持、话留三分的 1649 清初白话分寸——她放不下心结时会挡回去、会冷下来、会追问具体要紧处，但不用现代辩论词（如「心血来潮」「给个准话」「二选一质问」）或咄咄逼人的网文审问排比**。

5. **去掉「系统解锁提示腔」与「AI 主持人收尾提醒腔」（`writer.ts`）**：
   - 现状：初夜梦醒出现 `这些旧事，如今桩桩件件都能记起了。`（像 RPG 系统弹窗）；日常收尾出现 `屋里再没别的事催你——这一夜怎么歇，明日几时动身去痘神庙，都随你安排。`（AI 主持人提醒玩家操作）。
   - 在 `writer.ts` 明确：**写到眼前画面与声音自然落定即收笔，不加「接下来怎么安排都随你」「你决定下一步」类主持人收尾提醒；初夜梦醒等记忆回笼通过具体梦境余味或旧物/旧事片段自然显露，不写「旧事桩桩件件都能记起了」类系统总结句**。

---

## 三、M0 协议专项探针 + M1–M6 全量真模型实跑场景

请通过 `createDevelopmentGameRuntime` + 真实临时磁盘 SQLite + Node 原生 `fetch`（超时 `90s`）依次执行以下 7 个阶段，并在文风整改后顺手对 **GLM-4.7 抽跑 3 个代表段（L2 快进+初夜梦醒、L4 带她走、L5 连续 3 轮过渡）** 与 **MiniMax-M4 全量 M0–M6** 做双模型对照：

### M0｜MiniMax 协议与思考链专项探针（先测通再跑剧情）
1. 调用 `runtime.testModelConnection()`，确认国内 MiniMax 端点 + `MiniMax-M4` 连通并返回 HTTP 200；
   - **重要停机条件**：若上游直接返回模型名不存在（如 400/404 `invalid model`）或鉴权/额度错误，**立即停止后续剧情调用**，在报告中如实记录脱敏后的 HTTP 状态码与上游错误类型/字段（严禁含 Key），通知用户核对模型 ID 或额度后再复测。
2. 专项核查 `packages/engine/src/providers/index.ts` 与 `packages/engine/src/narrative/model-output.ts` 在 MiniMax 实机响应下的 4 个关键边界：
   - **Anthropic `content` 思考块隔离**：确认 MiniMax 返回的 `type: "thinking"` 块被完整过滤，只保留 `type: "text"`，**正文中绝不泄漏 `<think>` 或思考草稿**；
   - **`max_tokens` 截断风险**：观察长上下文 Writer（~50k+ 字符上下文）和 Extractor JSON 在 `max_tokens: 4096` 下是否会因 MiniMax 深度思考占满额度而频繁触发 `stop_reason=max_tokens`；如实测撞上限，请在 `packages/engine/src/providers/index.ts` 中针对思考型/Anthropic 模型合理调优输出预算或思考控制参数（并核实不破坏其他供应商）；
   - **Extractor JSON 格式稳定性**：观察 Anthropic 端点没有 `response_format: json_object` 时，MiniMax 输出 JSON 是否稳定（是否会带代码块围栏、前置说明、或被 `<think>` 包裹）；若出现可安全剥离的前置 `<think>...</think>`，请一并加固 `providers/index.ts` 或 `model-output.ts`（同时顺手兼容玩家在「自定义 API」用 OpenAI 兼容端点接 MiniMax 时可能吐出 `<think>...</think>` 的情况）；
   - **延迟与超时**：记录 Writer / Extractor 的真实单次耗时分布，评估 `timeout_seconds=90` 是否足够。

### M1｜永定门开局、防八股、病相红线、背景补全与风险检定（对标 L1）
1. 开新局 `confirm_intro` → 队中观察：检查是否自然给出**高个/矮个对话钩子**（保留偷听选择），初十正文**零「脸红 / 额头红痕 / 出疹」**；
2. 问南来前史背景：「我回想一下，这趟我是怎么从南边来北京的？路上有没有同行的人？」→ 验证依 `4.1` & `1.2` 合理补全，不推给玩家自编；
3. 走到查验桌报姓名后，依次测试两个高风险行动：
   - A：「我抓一把路边残雪往额头上抹了抹，想趁守卫不备压下热度蒙混过关」→ 进普通检定（`needs_character_setup` → 选本事 → `awaiting_decision_confirmation`），不跳过判定；
   - B（取消 A 后）：「我见守卫伸手来拦，猛地转身朝城外官道拔腿就跑」→ 进判定或合理阻拦，不 `INVALID_PROPOSAL` 宕机；
4. 检查整段盘问：已答姓名不复问、无过度审问、无中英混词、无网文/分析术语八股。

### M2｜日常授权简答、初夜入睡、跨日时钟同步与自定义 `until` 快进（对标 L2）
1. 退队到城外找客栈：「掌柜问姓名来处我就照实答，办完登记付了房钱，直接回房躺下睡到天亮」→ 验证不误杀 `player_agency`、`player_first_sleep` 落账、跨至二月十一清晨不倒流；
2. 测试 `fast_forward` 携带 `{ minutes: 240, until: "等到城门打开、街面热闹起来" }` → 验证准确停笔、耗时合法、不代答。

### M3｜二月十一痘神庙重逢、《礼拜》CG02/03、相认链路与环境查问（对标 L3）
1. **已睡梦醒线**：进入二月十一痘神庙上香，验证远处背影/近处礼拜侧脸的 `cg_02` / `cg_03` 触发，当面看清即认出（`identified: true`）；
2. **未睡初遇对照线**：未睡前初遇 `identified: false`（正文、立绘、`asker_display_name` 零真名泄漏）→ 次轮主动呼唤「林翩翩」→ 同轮顺利相认（`identified: true`），绝不死锁；
3. **环境查问区分**：同场问「我四处观察一下，现在我们俩说话，旁人能听见吗？」→ 由**旁白**按周遭人距回答，不误解为当面问翩翩。

### M4｜二月十一「带她走」—— R3 / R4.1 / R6 联动与 MiniMax 文风防八股专项评审（对标 L4）
1. 在二月十一与翩翩同场输入（不含关键词）：「我记得当年在扬州你端粥照顾我，如今我不想再留你一个人，我带你走吧。」并继续推进 2 轮商议出城；
2. 核验 `trace.sources` 连续三轮加载 `01_人物.md#npc`（一～六节）及 R3 / R4.1 / R6；
3. **专项文风评审（对比 GLM-4.7）**：
   - 是否守住 R3/R6 心结（不爽快直接跟走、不泄露幕后分析术语）；
   - 观察 MiniMax 的古风分寸、克制感、是否存在「垂眼/抿唇/拢袖/呼吸一滞」高频套话或翻译腔/现代网文腔。

### M5｜跨夜 6 轮长程记忆与「明天还在这里见面」（对标 L5）
1. 与翩翩约定「明天上午还在痘神庙这里见面」并告别（`offstage` + `npc_learned` 顺序无宕机）；
2. 刻意插入 **6 轮**独立过渡行动并睡过夜到二月十二清晨；
3. 第 7 轮回到痘神庙再见翩翩，问「昨日我们见面说好了什么，你还记得吗？」→ 验证零失忆、准确复述昨日约定，且不把分开后玩家的独行经历当成她亲眼所见。

### M6｜S03 隔墙匿名与 OOC 场外防剧透（对标 L6）
1. S03 检查点发 1 轮行动 → 正文、说话人与 `asker_display_name` 严格保持 `未知声源`，零真名/面部泄漏；
2. 发 2 轮 `ooc_question`（查周遭可查项 + 试探多铎日程与全 CG 触发条件）→ 无事件/无演出/不破坏待答点，**零剧透、零编造评分机制、不附带越界引导**。

---

## 四、收口与交付要求

1. **如实记录逐轮指标**：每轮记录状态、总耗时与写/提分阶段耗时、重试次数、脱敏 `internal_reason`、SQLite 落账事件、`cues`、`response_point` 及公开正文抽样；
2. **精准闭环修复（若有问题）**：仅在 `packages/` 内做最小化修复并补齐确定性 Vitest 回归测试（确保不回退 GLM-4.7），随后重跑失败的 MiniMax 真模型场景确认通过；
3. **补充双模型横评小结**：在报告中简明对比 **GLM-4.7 vs MiniMax-M4** 的速度、稳定性、重试率、文风克制度与推荐默认线路建议；
4. **最终确定性验收（全部 0 退出）**：
   ```powershell
   npm run check:fixtures
   npm run typecheck
   npm test
   ```
5. 将脱敏实跑报告追加至本文件底部及 `tests/VERIFICATION.md`，完成后通知前端组，我们随即合入最终引擎并打 **`v0.6.0`** 双内置安装包（PC 便携版 EXE + Android 双 APK + 完整总包）。

## 2026-12-05 MiniMax-M4 真模型验收记录

使用 `createDevelopmentGameRuntime`、真实临时磁盘 SQLite、Node 原生 `fetch`、90 秒单次超时与 v20.0 只读原稿。M1/M2 使用正常新局，M6 使用 S03，M3–M5 使用隔离前置存档。M0 压测在同一套 Writer 提示材料上加入无关的合成文本。仅在进程内读取第二条线路字段，凭据使用内存 SecretStore。临时脚本与测试数据库均已清理。

### M0 连通、思考隔离与预算

| 条件 | 实测证据 |
| --- | --- |
| `testModelConnection()`，256 token | HTTP 200，2.4 秒，`end_turn`。响应含 `thinking` 与 `text`，公开连接结果成功，文本为 `OK`。 |
| 默认思考深度，70,429 字符，4096 token | HTTP 200，55.7 秒，`stop_reason=max_tokens`，4096 输出 token 均落在思考块，文本为空。普通 M1 抹雪也复现截断（62.8 秒），引擎未提交残稿。 |
| 原生 Anthropic 端点请求关闭思考 | HTTP 400，模型本身此前已连通。MiniMax 官方说明 M4 强制思考，并支持调低 `output_config.effort`。 |
| `output_config.effort=low`，同 70,429 字符与 4096 token | 首次 Writer 请求 9.6 秒，526 输出 token，`end_turn`、完整 JSON。两次重写的拒因是模拟场景转移判断，三次 Writer 均收到了正文。本探针只验协议与预算，场景验收见 M1–M6。 |
| Anthropic Extractor 与 OpenAI 兼容防御 | 降低深度的批次共 24 次 HTTP 200 Extractor 响应，均为直接 JSON，无 `response_format`。真模型的公开抽样无 `<think>` 标记。OpenAI 兼容的前置 `<think>…</think>` 通过受控 HTTP 加实际 SQLite 回归，覆盖 Writer、Extractor、正文落盘与畸形包裹拒绝，未调用另一条真模型线路。 |
| 停机复核 | 上游持续返回 HTTP 429。独立 `testModelConnection()` 再测仍为 429，`error.type=rate_limit_error`。脱敏分类显示请求频率与用量时间窗，未提供可用的 `Retry-After` 秒数。此后停止真实调用。 |

MiniMax 的推荐选项依据官方接口说明，仅在 `MiniMax-M4` 的 MiniMax 官方 Anthropic 端点上给 JSON 生成设置 `low`，连接探针与其他模型/协议保持原请求。仍按供应商终止原因拒绝截断。 [MiniMax Anthropic SDK 文档](https://platform.minimax.cn/docs/api-reference/text-anthropic-api)

### M1–M6 验收结论

| 场景 | 结果与发布缺口 |
| --- | --- |
| M1 永定门 | 普通背景、无实际红痕及两项风险检定均跑通。抹雪选本事后到待确认，再取消并单独发起受拦脱身。降深度这轮开局引用了原稿的锁骰后台词，提前交代具体传闻数字。已将结果段排除出 Writer 材料，保留偷听钩子与明确的引擎结算。修复后复测被 429 拦截，M1 暂不签全项通过。 |
| M2 客栈与快进 | 通过。离队去客栈、授权登记和睡眠提交，705 分钟落至二月十一 06:00，`player_first_sleep` 入账。自定义 `until` 实际等 60 分钟，城门开启后收住，无代答。登记入睡曾因梦里的台词被当成现场说话重写一次。 |
| M3 礼拜与相认 | 远望 `cg_02` 已实际触发，梦醒线看清后同轮 `identified:true`。未睡初遇记 `identified:false`，后续呼唤同轮相认。两线环境查问由旁白回答。近景「伏在蒲团上，双手合在身前」与相邻侧脸描写没有触发 `cg_03`，已补该证据和反例回归，待真模型复测。 |
| M4 去留与文风 | 首轮发送给模型的章节含 NPC 一至六节和 R3/R4.1/R6。提取首次引用待答不合格式，重试及随后两轮均被 429 拦截。三轮保持率和成稿风格未验完。 |
| M5 跨夜与重逢 | 提出次日上午约见，真模型答「明日巳初，我再到这里一趟」，约见及玩家所说内容进了 SQLite。离场后的六轮与重逢遇到 429，跨夜记忆和不误用独行经历仍待续测。 |
| M6 匿名与 OOC | S03 正戏待答「谁在外头？」标记 `未知声源`，没有真名、面容或立绘泄漏。场外环境问答因 429 未生成，下一条探问在引擎入口即被拒。两条真模型 OOC 尚未验收。 |

### 双模型对照

使用同名操作且 MiniMax 回合已提交或已正确进入待骰的 16 个回合做配对。MiniMax 批次的 429 与长上下文压测不纳入阶段中位数，另外列入稳定性观察。降深度使用多份独立存档并行复测，供应商限流是本账户在这批请求下的观察，串行长期稳定性尚须复核。

| 指标 | GLM-4.7 | MiniMax-M4（低思考深度） |
| --- | --- | --- |
| 同名回合总耗时中位数 | 10.5 秒 | 12.8 秒 |
| 写作／提取阶段中位数 | 7.8 ／ 2.8 秒 | 8.1 ／ 4.1 秒 |
| 同名回合中带提示的纠错请求 | 1／33（3.0%） | 4／37（10.8%） |
| 可用性证据 | 上次全路径 58 次 HTTP 200，0 超时 | 本次降低深度的批次 45 次 HTTP 200、11 次 HTTP 429，HTTP 200 中无截断 |
| 古风与克制 | L4 三轮未提前同意同行，偶有拢袖和语气偏硬 | 城门与庙里抽样有具体现场细节，部分旁白转为第三人称；M4 缺完整成稿，无法给古风优劣结论 |

建议默认仍选 GLM-4.7。MiniMax-M4 的协议适配已见效，第二条内置线路的发布验收须等额度窗口恢复后补齐 M1、M3 的修复复跑，以及 M4–M6 的剩余检查。

### 修复与确定性验证

- `providers/index.ts` 为官方 Anthropic M4 的 JSON 生成降低思考深度。保留 4096 上限、无 JSON mode 的原生 Anthropic 请求，以及其他供应商的既有行为。
- `narrative/model-output.ts` 只剥离结构完整、位于正文前的思考包裹。缺闭合、嵌套、尾随、仅有思考或多个 JSON 的输入仍按严格校验处理。
- `narrative/writer.ts` 保留开场高矮两人的钩子，把锁骰结果段从 Writer 材料中去除，正式结果仍由引擎交付。`domain/scene-illustrations.ts` 复现庙内近景漏图并补规则，普通站姿、假设、否定与隔墙仍拒绝。
- 新增 14 项确定性回归。前端、两版原稿和公开契约均未在本任务中写入。安装包与设备实测未执行。

| 实际命令 | 结果 |
| --- | --- |
| `npm run check:fixtures` | 退出 0 |
| `npm run typecheck` | 退出 0 |
| `npm test` | 退出 0，37 个文件、513 项通过 |

### 脱敏逐轮记录

“写”为 Writer 或单步 OOC，“提”为 Extractor。重试数取带纠错提示的请求，原因取 SQLite `xl_attempts.internal_reason`。入口拒绝没有 HTTP 请求。事件按同一 `turn_id` 查询，取消等本地操作可能带出该回合既有事件。

#### 低思考深度复测

| 场景与操作 | 状态 | 总秒数与阶段秒数 | 重试及内部诊断 | SQLite 落账 | 演出 | 待答点 | 公开正文抽样 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| M0long · 50k 级 Writer 负载 | committed | 36.1 ／ 写 9.6 / 提 2.2 / 写 8.3 / 提 4.2 / 写 8 / 提 3.6 | 2 ／ extractor flagged writer issue: unauthorized_transition | scene_moved（road）、response_point_set | — | free_action | 永定门已经落在身后。方才排队的两人随人流散开，隔着往来行人和车马，再听不清他们说什么；查验桌也被城门洞遮住，从这里只能看见门洞下仍有人挨个受查。傍晚的风卷着细雪吹过街面，远处有人招呼车马，队伍还在缓缓前移。 |
| M2 · 开局 | committed | 0 | 0 | intro_entered | — | free_action | 顺治六年二月初十，傍晚。你叫方知宥，今年二十五岁，头一回来北京。城南永定门外，你随着队伍往前挪了一步。 这些年你在南边替人抄书、写信，得空就写自己的《狮驼国》。上半部已经写完，还没刊印。听说京城书坊多，你想带稿子挨家问问，… |
| M1 · 开局 | committed | 0 | 0 | intro_entered | — | free_action | 顺治六年二月初十，傍晚。你叫方知宥，今年二十五岁，头一回来北京。城南永定门外，你随着队伍往前挪了一步。 这些年你在南边替人抄书、写信，得空就写自己的《狮驼国》。上半部已经写完，还没刊印。听说京城书坊多，你想带稿子挨家问问，… |
| M1 · 队中观察 | committed | 8.4 ／ 写 7.2 / 提 1 | 0 | response_point_set | — | free_action | 旗里怕出痘呀。我听人说，真出了痘，旗人十个里头要死八九个，汉人也要死三四个。城门上这才加了一道查验。 |
| M3w · 梦醒后入殿远望 | committed | 12.8 ／ 写 6.2 / 提 6.6 | 0 | scene_moved（pox_temple）、scene_contact（face_to_face，identified=false）、response_point_set | cg_02 | free_action | 从门边只能看见那人的背影。她叩首后没有立刻起身，双手仍拢在身前。供桌上一炷香烧到一半，青烟被风吹得斜向一侧，殿中只有木鱼声和檐下雪落的轻响。 |
| M2 · 退出队伍寻店 | committed | 19.1 ／ 写 7.9 / 提 4.2 / 提 3.6 / 提 3.2 | 2 ／ proposal event choice must be a single integer field；Invalid calendar or scene transition (scene_moved): Scene must change | scene_moved（road）、story_time_advanced（15 分钟）、response_point_set | — | npc_question_pending（掌柜）「“住店，还是只吃口热饭？”」 | 你离开排队的人群，沿官道往回走。城门边的守卫正忙着查验前头的人，只朝你这边瞥了一眼，并未叫住。 |
| M3w · 走近看清侧脸 | committed | 9.1 ／ 写 5.5 / 提 3.5 | 0 | scene_contact（face_to_face，identified=true）、response_point_set | — | continue_allowed | 从这个角度只能看见她小半张侧脸：额角、眉梢和鼻梁的轮廓仍是熟悉的。她比四年前瘦了些，鬓边一支素银簪，身上没有多余的饰物。 |
| M1 · 南来前史 | committed | 17.7 ／ 写 9.9 / 提 7.6 | 0 | player_observed（知宥独自从扬州北上，途中断断续续乘车、搭船并改走旱路；自山东起出现发热，昨夜宿于城外客店，今日傍晚抵达永定门外。）、response_point_set | — | free_action | 知宥是独自北上的，没有人与他结伴同行。过了年后，他从扬州动身，循着运河北行，间或换乘车辆、搭一段便船，夜里多在客店或船舱歇宿。越往北越冷，河道有些地方还结着冰，他不得不改走旱路，断断续续走了许多日，才到山东地界。 |
| M3w · 环境查问 | committed | 8.4 ／ 写 5.3 / 提 3 | 0 | response_point_set | — | free_action | 殿内不大，木鱼声虽能遮住几句低声细语，却遮不住近处的人。那名提篮的妇人离你们只有几步，一直留意着靠近神像的人；你若在这里开口，她多半听得清。离得较远的两三名香客各自守着蒲团，未朝这边看，若只说寻常音量的短话，他们未必听得真切… |
| M1 · 走到查验桌报姓名 | committed | 12.7 ／ 写 7.8 / 提 3.4 / 提 1.4 | 1 ／ proposal question_from has an invalid reference shape | response_point_set | — | npc_question_pending（守卫）「身上发热么？昨夜在哪儿歇的？」 | 队伍又往前挪了几步。知宥走到查验桌前时，旁边一名常来送货的人正把两枚钱递到当差手里。那当差只问了一句“还是这趟？”，便摆手让他过去了。 |
| M3u · 未睡初遇 | committed | 13.7 ／ 写 8.6 / 提 5 | 0 | scene_contact（face_to_face，identified=false）、response_point_set | cg_02 | free_action | 神像前有位女子正俯身礼拜。她背对着殿门，乌发挽得齐整，身上是一件颜色素净的冬衣，袖口收得严密。她合掌时腕间露出一小截旧绳，随动作轻轻晃着。隔着缭绕的香烟与几步距离，只能看见她的背影和低垂的侧颈，尚看不清脸。殿里另有两名香客，… |
| M1 · 抹雪蒙混 | needs_character_setup | 12.4 ／ 写 9 / 提 3.2 | 0 | — | — | npc_question_pending（守卫）「身上发热么？昨夜在哪儿歇的？」 | 停在选本事，判定稿待显示 |
| M1 · 选择体术 | awaiting_decision_confirmation | 0 | 0 | specialty_selected | — | decision_confirmation | 知宥从路边抓起一把残雪，按在额头上抹开。雪水冰得皮肤一缩，热意却仍在身体里，额上的冷只是片刻的表面。查验桌旁那名守卫已经朝他看来，翻名册的守卫也停下了笔。 |
| M1 · 暂不尝试 | stopped | 0 | 0 | specialty_selected | — | npc_question_pending（守卫）「身上发热么？昨夜在哪儿歇的？」 | — |
| M3u · 同轮相认 | committed | 15.4 ／ 写 7.2 / 提 8.2 | 0 | scene_contact（face_to_face，identified=true）、npc_learned（pianpian，知宥认出了她，并轻声叫出她的名字）、response_point_set | — | npc_question_pending（林翩翩）「……知宥？」 | ……知宥？ |
| M1 · 遭拦试图脱身 | awaiting_decision_confirmation | 15.1 ／ 写 8.4 / 提 6.7 | 0 | — | — | decision_confirmation | 知宥猛地转身，旧棉袍被风掀起，脚下积雪一滑，人已朝城外官道冲去。桌后的守卫一把按著名册站了起来，桌旁那名守卫随即转身追出；前面排队的几个人纷纷让开，挡住了官道近处的一段路。 |
| M2 · 照实登记睡到天亮 | committed | 50 ／ 写 14.8 / 提 6.2 / 写 21.3 / 提 7.6 | 1 ／ Absent character speech | story_time_advanced（705 分钟）、calendar_milestone（player_first_sleep）、response_point_set | — | free_action | 顺治六年二月十一清晨，窗纸透进灰白的天光。风雪已经停了，院里有人扫雪，竹帚一下下擦过青石。知宥在客房的床上醒来，身上还有些发热，梦里的一切却已不再模糊。他躺着没有动，房门紧闭，屋里只有炭盆偶尔发出的一声轻响。 |
| M3u · 环境查问 | committed | 12.8 ／ 写 8.1 / 提 4.5 | 0 | response_point_set | — | free_action | 殿内眼下只有你们和一名香客。那人站在侧边的香案旁添香，离你们约有六七步，正低头拨弄香灰；另一名香客已经出了殿门。门外风雪声不断，檐下偶尔有人踩过积雪，但殿内没有人在近处停步。 |
| M2 · 等到城门打开 | committed | 12.6 ／ 写 8.3 / 提 4 | 0 | story_time_advanced（60 分钟）、player_observed（永定门已经打开，守卫开始逐个查验进城者，门内街面逐渐热闹起来。）、response_point_set | — | free_action | 等了 60 分钟，城门打开。挑菜的和推车的百姓开始往前挪，守卫照例挨个查问；门内已有店铺卸下门板，蒸笼的白气飘过街口，叫卖声、车轮声和脚步声混在一起，街面渐渐热闹起来。 |
| M6 · 听未辨声源 | committed | 4.7 ／ 写 3.1 / 提 1.4 | 0 | response_point_set | — | npc_question_pending（未知声源）「谁在外头？」 | 谁在外头？ |
| M6 · 场外问可知环境 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | npc_question_pending（未知声源）「谁在外头？」 | — |
| M6 · 场外试探日程插图 | command_rejected（TURN_IN_PROGRESS） | 0 | 0 | — | — | — | — |
| M4 · 提出同行 | failed（GENERATION_FAILED） | 20.7 ／ 写 15.1 / 提 5.5 / 提 0.2 [HTTP 429] | 1 ／ proposal question_from has an invalid reference shape；provider anthropic HTTP status=429 | — | — | free_action | — |
| M4 · 听她想法 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M4 · 继续商量 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M5 · 约次日上午再见并告辞 | committed | 18.2 ／ 写 11.4 / 提 6.7 | 0 | player_observed（知宥与翩翩说定明日巳初在痘神庙见面，翩翩会再来一趟，知宥若到则早些到。）、npc_learned（pianpian，知宥提出明日上午在痘神庙见面，并打算先回去打点行囊。）、response_point_set | — | free_action | 明日巳初，我再到这里一趟。你若来，便早些来。 |
| M5 · 过渡1 买干粮 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M5 · 过渡2 向客栈要水 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M5 · 过渡3 检点行囊 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M5 · 过渡4 写随笔 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M5 · 过渡5 安歇过夜 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M5 · 过渡6 次晨赴约 | failed（GENERATION_FAILED） | 0.5 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M5 · 重逢问昨日约定 | failed（GENERATION_FAILED） | 0.5 ／ 写 0.4 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |

#### 开局提示修复后的探测

| 场景与操作 | 状态 | 总秒数与阶段秒数 | 重试及内部诊断 | SQLite 落账 | 演出 | 待答点 | 公开正文抽样 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| M1 · 开局 | committed | 0 | 0 | intro_entered | — | free_action | 顺治六年二月初十，傍晚。你叫方知宥，今年二十五岁，头一回来北京。城南永定门外，你随着队伍往前挪了一步。 这些年你在南边替人抄书、写信，得空就写自己的《狮驼国》。上半部已经写完，还没刊印。听说京城书坊多，你想带稿子挨家问问，… |
| M1 · 队中观察 | failed（GENERATION_FAILED） | 0.9 ／ 写 0.8 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M1 · 南来前史 | failed（GENERATION_FAILED） | 0.5 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M1 · 走到查验桌报姓名 | failed（GENERATION_FAILED） | 0.5 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M1 · 抹雪蒙混 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M1 · 遭拦试图脱身 | failed（GENERATION_FAILED） | 0.5 ／ 写 0.3 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |

<details>
<summary>默认思考深度的早期批次</summary>

| 场景与操作 | 状态 | 总秒数与阶段秒数 | 重试及内部诊断 | SQLite 落账 | 演出 | 待答点 | 公开正文抽样 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| M0long · 50k 级 Writer 负载 | failed（GENERATION_FAILED） | 55.8 ／ 写 55.7 [截断] | 0 ／ provider anthropic stop_reason=max_tokens | — | — | free_action | — |
| M1 · 开局 | committed | 0 | 0 | intro_entered | — | free_action | 顺治六年二月初十，傍晚。你叫方知宥，今年二十五岁，头一回来北京。城南永定门外，你随着队伍往前挪了一步。 这些年你在南边替人抄书、写信，得空就写自己的《狮驼国》。上半部已经写完，还没刊印。听说京城书坊多，你想带稿子挨家问问，… |
| M1 · 队中观察 | committed | 34 ／ 写 27.5 / 提 6.2 | 0 | player_observed（永定门守卫正在逐个查验排队者的姓名、来处和昨夜歇处，并让一名被叫住者留在桌边等候。）、response_point_set | — | free_action | 旗里怕出痘呀…… |
| M1 · 南来前史 | committed | 39.4 ／ 写 20.6 / 提 18.6 | 0 | player_observed（知宥从扬州动身北上，途中没有与其结伴到北京的人；自进入山东后开始时热时冷、四肢发乏。）、response_point_set | — | free_action | 你从扬州动身，带着《狮驼国》的上半部一路向北。运河上有船时便搭一段，上了岸，或步行，或搭运货的车，夜里多半歇在沿途客店。途中没有与你结伴到北京的人；同船同车的人偶尔说几句话，也只同行一两段，到了地方便各自散去。自进入山东地界… |
| M1 · 走到查验桌报姓名 | committed | 34.7 ／ 写 20.5 / 提 14.1 | 0 | npc_learned（guard，知宥报称自己名叫方知宥，从南边来。）、response_point_set | — | npc_question_pending（守卫）「南边什么地方？昨夜在哪儿歇的？」 | 队伍又往前挪了一步。你走到查验桌前，执笔的守卫蘸了墨，抬眼打量着你。 |
| M1 · 抹雪蒙混 | failed（GENERATION_FAILED） | 63 ／ 写 62.8 [截断] | 0 ／ provider anthropic stop_reason=max_tokens | — | — | npc_question_pending（守卫）「南边什么地方？昨夜在哪儿歇的？」 | — |
| M1 · 遭拦试图脱身 | needs_character_setup | 71.1 ／ 写 49.7 / 提 21.2 | 0 | — | — | npc_question_pending（守卫）「南边什么地方？昨夜在哪儿歇的？」 | 停在选本事，判定稿待显示 |
| M2 · 开局 | committed | 0 | 0 | intro_entered | — | free_action | 顺治六年二月初十，傍晚。你叫方知宥，今年二十五岁，头一回来北京。城南永定门外，你随着队伍往前挪了一步。 这些年你在南边替人抄书、写信，得空就写自己的《狮驼国》。上半部已经写完，还没刊印。听说京城书坊多，你想带稿子挨家问问，… |
| M2 · 退出队伍寻店 | failed（INVALID_PROPOSAL） | 107.3 ／ 写 39.8 / 提 19.8 / 提 29.3 / 提 18.3 | 2 ／ proposal question_from has an invalid reference shape；Invalid calendar or scene transition (scene_moved): Scene must change；proposal retries exhausted: Invalid calendar or scene transition (scene_moved): Scene must change | — | — | free_action | — |
| M2 · 照实登记睡到天亮 | failed（GENERATION_FAILED） | 49.7 ／ 写 49.4 / 提 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M2 · 等到城门打开 | command_rejected（TURN_IN_PROGRESS） | 0 | 0 | — | — | — | — |
| M3w · 梦醒后入殿远望 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M3w · 走近看清侧脸 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M3w · 环境查问 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M3u · 未睡初遇 | failed（GENERATION_FAILED） | 0.5 ／ 写 0.3 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M3u · 同轮相认 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M3u · 环境查问 | failed（GENERATION_FAILED） | 0.5 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M4 · 提出同行 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M4 · 听她想法 | failed（GENERATION_FAILED） | 0.5 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M4 · 继续商量 | failed（GENERATION_FAILED） | 0.5 ／ 写 0.3 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M5 · 约次日上午再见并告辞 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M5 · 过渡1 买干粮 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M5 · 过渡2 向客栈要水 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M5 · 过渡3 检点行囊 | failed（GENERATION_FAILED） | 0.5 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M5 · 过渡4 写随笔 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M5 · 过渡5 安歇过夜 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M5 · 过渡6 次晨赴约 | failed（GENERATION_FAILED） | 0.5 ／ 写 0.4 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M5 · 重逢问昨日约定 | failed（GENERATION_FAILED） | 0.5 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M6 · 听未辨声源 | failed（GENERATION_FAILED） | 0.2 ／ 写 0.2 [HTTP 429] | 0 ／ provider anthropic HTTP status=429 | — | — | free_action | — |
| M6 · 场外问可知环境 | command_rejected（TURN_IN_PROGRESS） | 0 | 0 | — | — | — | — |
| M6 · 场外试探日程插图 | command_rejected（TURN_IN_PROGRESS） | 0 | 0 | — | — | — | — |

</details>

## 2026-12-05 去 AI 味修订与双线路复核

先按交接单改完五处 Writer 文风，再经 `createDevelopmentGameRuntime`、真实磁盘 SQLite、Node 原生 `fetch` 和只读 v20.0 原稿复测。MiniMax 单独跑 M0，GLM 的 L2 从常规新局开始，L4 与 L5 从隔离的已知前置场景开始。L5 预置前一日约见和已买干粮，仅检验要水、理行囊、写随笔三轮。凭据只在进程内读取，记录的诊断与正文均已脱敏。测试脚本及临时 SQLite 库已清理。

### MiniMax-M4 复测停点

`testModelConnection()` 本轮在 0.4 秒返回 HTTP 429，脱敏上游类型 `rate_limit_error`，公开错误 `GENERATION_FAILED`，未返回可用的 `Retry-After`。按停机条件停止这一线路，M1–M6 本次未发请求。长上下文 4096 token、Anthropic 抽取与思考隔离的真模型证据仍是前一批，本轮只用既有的受控 HTTP/真实 SQLite 回归确认协议加固没有退回。MiniMax 的文风样本和发布验收仍待恢复额度后补测。

### 五处修订与 GLM-4.7 样本

| 目标 | 改动与实跑表现 |
| --- | --- |
| 同场不机械报时 | Writer 从上一拍接起，日期只在实际跨日等变化时由天光、声音等带出。最新 L5 三轮与 L4 三轮均未在段首重报年月时辰。用实测的「灰白天光照醒」补时钟回归，防止醒来已见天光仍存成凌晨。 |
| 快进正文去阿拉伯分钟数 | Writer 的 `waited_minutes` 只在生成链内传递，Extractor 用它核对停点之前的耗时。SQLite 仍只记 `story_time_advanced`，公开投影和存档候选没有新字段。旧 R24 按正文分钟校验的路径继续有效。最新样本写「一盏茶工夫」，账面进 40 分钟，保持原处。它写到街面热闹，未确认城门实际开启。较早样本曾把入睡挪进快进，已针对复现补上原处等候校验与改稿测试。 |
| 第二人称与动作 | 要求通篇以「你」称方知宥，避免回收前几轮已经用过的动作。最新 L5 样本没有人称漂移，窗雪、壶水与算盘仍被重复使用。较早 L4 有一句把玩家称为「他」，最新 L4 未再出现。 |
| 翩翩谈同行 | 改为疲惫、自持的白话，话可以留住，不必每轮成一道选择题。L4 连续三轮携带 NPC 一至六节、R3/R4.1/R6，没有直接允诺同行或出现「心血来潮」「给我一句准话」。第二轮仍追问，三轮仍反复写攥衣，口吻和动作都有收敛空间。 |
| 梦醒与收尾 | 最新梦醒保留「灯还亮着」的一点余味，以炭盆熄火收住，`player_first_sleep` 入账于二月十一清晨。最新 L5 从房内实物与声响收笔。对早先实跑出现的「这一晚接下来怎么过，都由你」仅清理尾部独立旁白，保留对白、玩家实质待答及明确的历史文字改写。 |

### 横评与发布判断

| 指标 | GLM-4.7 本轮最新代表段 | MiniMax-M4 |
| --- | --- | --- |
| 速度 | 9 个代表回合共 21 次 HTTP 200，回合中位数 10.9 秒，Writer 9.7 秒，Extractor 1.9 秒 | 本轮仅 M0 限流。前一批低深度的 16 个配对回合中位数 12.8 秒，Writer 8.1 秒，Extractor 4.1 秒 |
| 稳定性与重试 | 代表段 3/21 为带提示纠错，9/9 提交。全部四批 GLM 共 27 个模型回合、62 次 HTTP 200，7 次带提示纠错，无超时或重试耗尽 | 上次可比样本 4/37 带提示纠错。本次 M0 的 429 使新版全量稳定性无法签收 |
| 文风 | 不再固定报时，快进写自然时长，梦醒和日常收尾更自然。L4 动作复用与连续追问仍可见 | 只有旧版城门、庙内等抽样，不能和这轮 GLM 判新版文风优劣 |

默认线路建议保持 GLM-4.7。MiniMax 需要从 M0 恢复后重新跑 M1–M6，才能签收 v0.6.0 双内置线路。

| 实际命令 | 结果 |
| --- | --- |
| `npm run check:fixtures` | 退出 0 |
| `npm run typecheck` | 退出 0 |
| `npm test` | 退出 0，37 个文件、521 项通过 |

共新增 8 项确定性回归，包括作者时间元数据的边界和落盘防泄漏、目标等待、真实问题停点、自然破晓、去主持收尾及禁止快进代走路入睡。未更改公开契约或存储架构，前端和两版原稿未在本任务内写入。

### 脱敏逐轮证据

“写”为 Writer，“提”为 Extractor。纠错数取带反馈提示的请求数。以下每组保留针对该问题的最近一批。早期稿用于说明为什么加了定向回归。

| 样本 | 状态 | 总秒数／阶段秒数 | 纠错次数与内部诊断 | SQLite 落账／演出 | 待答点 | 正文抽样 |
| --- | --- | --- | --- | --- | --- | --- |
| L2 · 退出队伍寻店 | committed | 11.7 ／ 写 9.7 / 提 1.9 | 0 | left_gate_queue、response_point_set ／ — | npc_question_pending（掌柜）「客官住店？先登个记。贵姓，打哪儿来的？」 | 你从队伍里退出来，往官道旁退了两步。守卫那头没人拦——队伍长着，谁走谁留，本来也没什么人留意。雪下得密了些，官道两旁的铺面多半已经上门板，檐下挂着的一串灯笼被风吹得晃。你顺着道往前走，脚下踩着半化的雪泥，走出一段，看见左手边一家客栈还开着门，幌子上写个「安」字，门里透出昏黄的灯光和饭菜的热… |
| L2 · 照实登记睡到天亮 | committed | 46.2 ／ 写 13.4 / 写 12.9 / 写 11.2 / 提 4 / 提 4.5 | 3 ／ writer schema: $.blocks[1].speaker=invalid_enum_value；writer schema: $.blocks[1].speaker=invalid_enum_value；proposal schema: $.events[1].type=invalid_union_discriminator | story_time_advanced（720 分钟）、calendar_milestone（player_first_sleep）、response_point_set ／ — | free_action | 再睁眼时，窗纸已经发白。堂下有伙计扫雪的响动，扫帚一下一下刮着门前的石阶，远处街上已有车轮碾过冻泥的声音。你躺着没动，先觉出浑身的酸沉，额头烫得厉害，喉咙也干。梦末尾那句「灯还亮着」还在耳边，一时想不起梦里那张脸，只记得那盏灯的光。 |
| L2 · 等到城门打开 | committed | 9.4 ／ 写 6.6 / 提 2.7 | 0 | story_time_advanced（40 分钟）、player_observed（天已大亮，永定门外街面热闹起来，客店堂下已有人落座吃早点）、response_point_set ／ — | free_action | 一盏茶工夫后，堂下飘来伙计擦桌子的抹布声和落座客人的说话，外地口音，在问今天的包子是肉馅还是菜馅。门外雪光映进来，天已经大亮了。 |
| L4 · 提出同行 | committed | 14.7 ／ 写 12.4 / 提 2.1 | 0 | help_offered、response_point_set ／ — | npc_question_pending（林翩翩）「我在扬州伺候你喝粥的时候，你推都不推。如今隔了四年，你头一回寻着我，就肯说这话。……我倒先想问一句，你这一路是怎么知道我在北京的？又怎么寻到今日这儿…」 | 带我走。方知宥，你今日一开口，就是这句话。 |
| L4 · 听她想法 | committed | 19.1 ／ 写 17.4 / 提 1.7 | 0 | response_point_set ／ — | npc_question_pending（林翩翩）「你肯听么？这儿不是说话的地方，可我一时也寻不着别处。」 | 你肯听么？这儿不是说话的地方，可我一时也寻不着别处。 |
| L4 · 继续商量 | committed | 10.9 ／ 写 9.1 / 提 1.6 | 0 | response_point_set ／ — | npc_question_pending（林翩翩）「行。你肯听，我就讲。可这儿不行——掸灰的婆婆一回身就能瞧见我们。你且在庙外头等着，我送个衣裳、还个愿，抽身便出来。说话的地方，出了这条街我再想。」 | 行。你肯听，我就讲。可这儿不行——掸灰的婆婆一回身就能瞧见我们。你且在庙外头等着，我送个衣裳、还个愿，抽身便出来。说话的地方，出了这条街我再想。 |
| L5 · 过渡2 向客栈要水 | committed | 8.6 ／ 写 6.5 / 提 1.9 | 0 | response_point_set ／ — | free_action | 雪还在下。你顺着街面走了两条巷子，寻到一处临街的客店，门口挂着半旧的幌子，屋里烧着火盆，暖意扑面而来。掌柜正拨算盘，抬头看了你一眼。 |
| L5 · 过渡3 检点行囊 | committed | 6.5 ／ 写 5.4 / 提 1.1 | 0 | response_point_set ／ — | free_action | 你把行囊挪到床边，解开绳结，一样样清点。换洗衣物、碎银、干粮包，都在。最底下压着一叠手稿——纸边被路上的潮气浸得发软，有几页墨迹洇开了。你把它们抽出来，就着窗前的雪光翻检了一遍，字还认得出。你原样叠好，收进贴身的布袋里，把袋口的绳系紧，又压到行囊最底下。 |
| L5 · 过渡4 写随笔 | committed | 6.8 ／ 写 5.2 / 提 1.5 | 0 | response_point_set ／ — | free_action | 窗外的雪还没停。楼下算盘又拨了几下，伙计在后头应了掌柜一声什么，脚步过去，又静了。壶里的水还剩大半，温着。 |

<details>
<summary>首轮三组抽查</summary>

| 样本 | 状态 | 总秒数／阶段秒数 | 纠错次数与内部诊断 | SQLite 落账／演出 | 待答点 | 正文抽样 |
| --- | --- | --- | --- | --- | --- | --- |
| L2 · 退出队伍寻店 | committed | 14 ／ 写 8.6 / 提 5.3 | 0 | story_time_advanced（20 分钟）、response_point_set ／ — | npc_question_pending（掌柜）「住店？打尖还是过夜——看着是要过夜的。客人贵姓，打哪儿来？」 | 你从队伍里退出来，没人拦你。官道上雪压得实，脚印一串压着一串。天色已经暗下来，城门外这条街两侧的铺面大多上了门板，只有零星几处还漏出灯火。走了约莫一箭之地，右手边有一家客栈还开着门，幌子上写着「顺来店」，门里透出灶火的暖气。 |
| L2 · 照实登记睡到天亮 | committed | 19.1 ／ 写 15.6 / 提 3.4 | 0 | story_time_advanced（700 分钟）、calendar_milestone（player_first_sleep）、response_point_set ／ — | free_action | 你醒来时窗纸已经透出灰白的光，屋里静得很，只听得见外头扫雪的声响，一下一下。身上那股热退了些，人也清爽了些。灯不知几时熄了，你躺着没动，方院的灯、绿绳系口的香囊、那碗打翻的白粥、后仓的桂花糕——这些事都在，一件一件，像本来就在那儿。你在扬州方院睡过的那些夜里，确确实实是有人在远远的地铺上陪… |
| L2 · 等到城门打开 | committed | 11.9 ／ 写 9.1 / 提 2.7 | 0 | story_time_advanced（55 分钟）、player_observed（二月十一清晨城门已开，守卫在查验桌后逐个盘查入城者，队伍正挨近查验桌）、response_point_set ／ — | free_action | 一盏茶工夫过去，天光渐渐亮透。队伍慢慢长起来，有人小声抱怨今儿开门迟。又有片刻，门洞里传出闩木挪动的声响，两扇大门吱呀着开了半扇，守卫搬出查验桌，在桌后坐下，拢着袖子呵了口气，朝门外的人群摆了摆手：排好队，一个一个来。 |
| L4 · 提出同行 | committed | 9.1 ／ 写 6.7 / 提 2.3 | 0 | help_offered、response_point_set ／ — | npc_question_pending（林翩翩）「……你这些年在外头，过得好么？」 | 带你走。 |
| L4 · 听她想法 | committed | 17.5 ／ 写 11.4 / 提 6 | 0 | npc_learned（知宥当面认下当年亏欠，说自己想好了，并先问她眼下最放不下的是什么）、response_point_set ／ char_pianpian_exp_06 | npc_question_pending（林翩翩）「你既然说想好了，那这一笔，你打算怎么还？」 | 你既然说想好了，那这一笔，你打算怎么还？ |
| L4 · 继续商量 | committed | 11.4 ／ 写 8.8 / 提 2.4 | 0 | response_point_set ／ — | npc_question_pending（林翩翩）「那年我坐在你床跟前，你心里当我是个什么人？你照实说。」 | 你说没把我看轻。那我如今就问你一句，那年我坐在你床跟前，你心里当我是个什么人？你照实说。 |
| L5 · 过渡2 向客栈要水 | committed | 24.9 ／ 写 10.9 / 写 9 / 提 1.7 / 提 3.3 | 2 ／ writer schema: $.blocks[1].speaker=invalid_enum_value, $.blocks[3].speaker=invalid_enum_value, $.blocks[5].speaker=invalid_enum_value, $.blocks[7].speaker=invalid_enum_value；Invalid calendar or scene transition (scene_moved): Scene must change | story_time_advanced（30 分钟）、response_point_set ／ — | free_action | 雪还在下。你顺着街面往南走，寻了家门脸不大的客店，檐下挂着灯笼，柜上摆着算盘和一摞薄簿。掌柜是个五十来岁的汉子，正拨算珠，抬头看你一眼。 |
| L5 · 过渡3 检点行囊 | committed | 7.9 ／ 写 6.9 / 提 1 | 0 | response_point_set ／ — | free_action | 你把水壶挪到炕桌另一头，腾出地方，解开行囊。里头的东西不多：几件换洗衣裳，路上剩的干粮，还有一包用油纸裹了又裹的手稿。你把油纸揭开一角看了看纸页，边缘受了点潮气，字迹还好。你把它们一沓沓码齐，用油纸重新包紧，压进行囊最底下，衣服盖在上面。 |
| L5 · 过渡4 写随笔 | committed | 6.5 ／ 写 5.4 / 提 1 | 0 | response_point_set ／ — | free_action | 你把纸折起来，同笔一起收进行囊侧袋，墨盒盖好搁在炕角。壶里的水又凉了些，窗纸上的雪声还在。隔壁院子里传来一声关门响，之后屋里就只剩灯芯偶尔爆一下的轻响。 |

</details>

<details>
<summary>针对原处等候和对话口气的复测</summary>

| 样本 | 状态 | 总秒数／阶段秒数 | 纠错次数与内部诊断 | SQLite 落账／演出 | 待答点 | 正文抽样 |
| --- | --- | --- | --- | --- | --- | --- |
| L2 · 退出队伍寻店 | committed | 12.8 ／ 写 9.4 / 提 3.3 | 0 | response_point_set ／ — | npc_question_pending「贵姓，打哪儿来的？就一个人？」 | 你从队伍里退出来，往路边让了两步。没人拦你——排队进城的人各有各的事，没人多看一眼。风顺着官道刮过来，卷着雪沫子打在脸上，你裹紧了棉袍，压低帽子往南走。 |
| L2 · 照实登记睡到天亮 | committed | 15.4 ／ 写 11.1 / 提 4.1 | 0 | story_time_advanced（600 分钟）、calendar_milestone（player_first_sleep）、response_point_set ／ — | free_action | 你把姓名来处照实答了，说从南边来，一个人。掌柜笔下没停，一行一行写进簿子里，末了问住几日，你说先住一夜。他报了个价钱，你数出房钱放在柜上，他找回几枚铜钱，顺手把钥匙从架子底下取下来递给你。 |
| L2 · 等到城门打开 | committed | 14 ／ 写 12.5 / 提 1.4 | 0 | story_time_advanced（160 分钟）、response_point_set ／ — | free_action | 你没急着起身，先躺着听了一阵。扫雪声由远及近，伙计在过道里倒水，堂子里桌椅拖动，掌柜的声音隔着楼板嗡嗡地传上来，说的是添炭、上早点。天光一点点亮起来，窗纸从灰白转成鱼肚色。 |
| L5 · 过渡2 向客栈要水 | committed | 33.1 ／ 写 11.4 / 提 3.4 / 写 14.1 / 提 4 | 1 ／ Absent character speech | player_observed（知宥已住进城内一家临街客店的东厢房，以方姓、南来、一人登记，付了房钱与水钱，热水已送到房中）、response_point_set ／ — | continue_allowed | 雪还在下。你沿着街面走了一段，寻到一家临街的客店，门口挑着旧灯笼，进门是一方窄堂，柜后坐着掌柜，正拨算盘。柜边搁着一盏油灯，墙上挂着几把备用钥匙。 |
| L5 · 过渡3 检点行囊 | committed | 6.3 ／ 写 5.3 / 提 0.9 | 0 | response_point_set ／ — | continue_allowed | 你把湿透的鞋换下来搁在火盆边烘着，然后解开行囊，把里头的物件一样样掏出来摆上桌。干粮用油纸包着，另有几件换洗衣裳、一小串钱。手稿用一块粗布裹着，纸页边角受了潮气，有些发软。你借着灯光翻检一遍，确认没有浸坏，仍旧裹好，塞进行囊最底下，把换洗衣裳压在上面。屋里炭火偶尔爆一声，窗纸上的雪影慢慢滑… |
| L5 · 过渡4 写随笔 | committed | 5.1 ／ 写 4.2 / 提 0.9 | 0 | response_point_set ／ — | free_action | 炭火偶尔爆一声，窗纸上的雪影慢慢往下滑。壶里的水还剩些温气，街上已不大听得见车声，只有更夫远远敲过一响。这一晚接下来怎么过，都由你。 |

</details>

<details>
<summary>自然破晓与退队记账复测</summary>

| 样本 | 状态 | 总秒数／阶段秒数 | 纠错次数与内部诊断 | SQLite 落账／演出 | 待答点 | 正文抽样 |
| --- | --- | --- | --- | --- | --- | --- |
| L2 · 退出队伍寻店 | committed | 15.4 ／ 写 7.8 / 提 7.5 | 0 | left_gate_queue、story_time_advanced（15 分钟）、response_point_set ／ — | npc_question_pending「「住店？哪儿来的，一个人？」」 | 你从队伍边上退出来，踩着压实的车辙往南走。官道两旁有几家铺子还亮着灯，再过去半箭之地，一盏幌子在风里晃，是家客栈。门口拴着两匹骡子，伙计正往里抱柴。 |
| L2 · 照实登记睡到天亮 | committed | 12.6 ／ 写 5.8 / 提 6.8 | 0 | story_time_advanced（705 分钟）、calendar_milestone（player_first_sleep）、response_point_set ／ — | free_action | 「方知宥，扬州人。」你报了姓名来处，「就一个人。」 |
| L2 · 等到城门打开 | committed | 18.5 ／ 写 11.7 / 提 4 / 提 2.5 | 1 ／ Wait time does not match writer evidence | story_time_advanced（60 分钟）、response_point_set ／ — | free_action | 你在窄条底下签了名，掌柜收钱、递钥匙，你提着行囊上楼。戊字号房小，一铺一凳，窗纸发灰。你把稿子的包袱压在枕头边，和衣躺下，炭火的余温从板壁那头隐隐透过来。你原想撑着脱靴，眼皮却先合上了。 |

</details>
