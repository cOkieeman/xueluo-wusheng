# Codex 后端整改交接单：第 20 轮实跑问题全量修复（`v0.5.0` → `v0.6.0`）

- **制定日期**：2026-12-05
- **适用基线**：故事基线 `哀鸿·雪落无声_v20.0`（只读原稿，**严禁修改**）｜引擎基线 `v0.5.0`（提交 `b48d6e0`）
- **目录边界（严格遵守 `AGENTS.md`）**：
  - Codex 仅修改 `packages/contracts/`、`packages/engine/`、`tests/` 及验收文档 `tests/VERIFICATION.md`、`packages/engine/README.md`；
  - **严禁修改 `frontend/`**（前端组已另列独立清单，待你合入契约/引擎后同步联调）；
  - **严禁修改 `哀鸿·雪落无声_v20.0/` 与 `哀鸿·雪落无声_v19.0/`**；
  - 全部公开契约变更必须保持**向后兼容**，严禁引入公开投影剧透泄漏（`npm run check:fixtures` 必须 0 退出）。

---

## 背景：第 20 轮真人长局实跑暴露的后端根因

第 20 轮完整试玩（`GLM-4.7` + 本地 SQLite + `v20.0` 原稿）发现了 28 项问题，逐行排查后确认核心根因全部集中在后端 5 条管线，整理为 **T1–T5 五个工作包**（按优先级 P0 → P1 排列）：

---

## T1（P0 · 头号缺陷）：彻底修复上下文遗忘、NPC 记忆断联与 `assertVisible` 误伤

### 实测现象
- 守卫已问过姓名，隔几轮后重复追问姓名；
- 玩家与林翩翩约好次日再见，次日重逢时翩翩完全失忆、问玩家为何站在此处，追问昨日谈话时模型彻底靠幻觉瞎编；
- 玩家说「明天我们还在这里见面」触发引擎拒审宕机（「本轮无法落笔」）。

### 源码根因
1. **`packages/engine/src/runtime/jobs.ts` L164**：
   ```ts
   for (const candidateId of turn.parent_history.slice(-4))
   ```
   硬编码只读取最近 **4 个回合**的历史！上游一刀砍死后，`narrative/index.ts` L128 扩到 `10_000` 字毫无意义，第 5 轮前的名字、梦境、昨晚对话与约定全部丢失。
2. **`packages/engine/src/narrative/writer.ts` L114-L136**：
   `state.knowledge`（`npc_learned`）和 `state.reflection`（`npc_reflected`）虽然存进了 SQLite，但**从未注入 Stage 1 Writer 的提示词**，只被用在 `domain/narrative.ts` 的禁词表里。
3. **`packages/engine/src/domain/narrative.ts` L32-L37**：
   `assertVisible()` 用 `history`（当前仅 4 轮）来过滤 `state.knowledge` 计算 `undisclosed`。一旦某条 `npc_learned` 滚出最近历史且不在 `state.facts` 中，它就会被误判为「未公开私密信息」进入 `privatePhrases` 禁词表，Writer 只要提到相关短语即触发 `Private narrative material` 拒审甚至 3 次耗尽宕机。
4. **`packages/engine/src/domain/calendar.ts` L289**：
   `scene_moved` 每次换地点都会无条件重置 `identity_known: false, visibility: "offstage"`，而历史又只有 4 轮且 `state.knowledge` 未传入，次日换场后再遇翩翩如同彻底重置。

### 修复要求
1. **解除 4 轮硬截断**：在 `runtime/jobs.ts` `claim()` 中改为倒序加载历史候选块，直到覆盖足够的字符预算（例如上限 `24–32` 轮或约 `16,000` 字，再交由 `narrative/index.ts` 内的窗口预算裁切），同时保留长局性能（不要把 200 轮全文无限制塞进单次 prompt）。
2. **打通角色记忆与约定持久层**：
   - 将 `state.knowledge["pianpian"]`（在涉及翩翩在场/隔墙/可能相遇或 `recognized_pianpian` 为 true 时）以及 `state.reflection` 以明确标注「仅作幕后人物记忆与当前心境参考，禁止照念后台措辞或剧透未公开信息」的独立区块喂给 Writer；
   - 强化 Extractor 指令：当本轮产生**关键人物约定**（如「约好次日何处相见」）、**已报出的重要身份/去向**、**已谈及的旧事或核心表态**时，务必落入 `player_observed` 或 `npc_learned`，并同步写入 `establishedSummary()`，防止跨夜/换场后失忆；
   - `establishedSummary()` 增加「已与林翩翩相认（来自 `calendar.recognized_pianpian`）」的持久提示——即便换场重置了当场 `visibility`，若 `calendar.recognized_pianpian === true`，再次相遇时 Writer 必须明确知道**两人早已相认**，不再重演初见。
3. **修复 `assertVisible()` 误杀已发生剧情**：
   - `undisclosed` 不应把 `source === "heard_from_player"` 或历史中确实已由玩家/正文公开过的 `npc_learned` 误判为禁词；
   - `state.reflection` 的禁词检测应避免因 Extractor 写了极短日常短语（如 2–4 字高频词）而误杀正常正文（只拦真正的后台分析/私记内容，或要求 Extractor 在 `npc_reflected` 中用简洁完整的幕后判断句且校验时不误伤普通公共事实）。

---

## T2（P0 · 核心演绎）：「防八股」全程常驻 + `v20.0` 全量关键原稿补齐 + Reflection 联动触发

### 实测现象
- 翩翩把后台心里话原样念出来（「这话我信一半」）、频繁复读打翻粥与四年经历、台词偏网文尖锐腔（「这话轮得到你问我了？」）；
- 二月十一玩家提出「我带你走」时，翩翩跳过 **R3**（放弃原刺杀计划）和 **R6**（自我价值/被敬重的心结），甚至跳过 **R4.1**，只问了句怎么出城就直接答应跟走；
- 永定门守卫过度盘问、乱编「大夫看过没事就放人」（不了解痘神庙观察规矩）、拒绝补充开团前背景/常识（叫玩家自己编）、第 0 日凭空说额头有红痕、高矮两人出现却不给偷听对话钩子；
- 玩家额头抹雪过关等风险行为未触发检定。

### 源码根因
1. **防八股（「NPC 扮演规则 / 台词与动作升级」）几乎未加载且非全程触发**：
   - `01_人物.md#npc` 共 6 节（`7,604` 字），`narrative/index.ts` 目前**仅加载了「三、气口」1 节**，且因 `if (location === "yongding_gate") ... else if ...` 逻辑，**永定门开局连「三、气口」都完全跳过了**；
   - 防八股最核心的 5 节（`一、先让这个人判断和行动`、`二、让台词成为交谈`、`四、动作与旁白：让人在场，让意思有着落`、`五、林翩翩：把实时变化写成眼前的人`、`六、生成后只检查这些要紧处`）以及手册 `1.6 每个人都在过自己的日子（**而他们会防着你**）` **全引擎 0 加载**。
2. **关键基础设定章节从未加载**：
   - 手册 `2.3 难度怎么定，什么时候才掷`（全引擎从未加载；`2.2` 也仅玩家输入含「判定/掷骰」时加载）；
   - 手册 `3.3 城中的规则与生活`（`一、城门、转送与观察`、`三、住处与登记` 未加载）；
   - 手册 `4.1 方知宥` & `4.1f 知宥的病相和行动`（未加载），且 `writer.ts` L52 还硬塞了误导性的「初十的**脸红**与发热」；
   - 手册 `4.2 林翩翩`、`01_人物.md` 的 `二 判断这句话触到哪里` & `三 从她眼下的心情接话`（未加载）；
   - `pox_temple`（痘神庙）仅加载 `3.5 保证相遇表`，未加载 `5.3a 二月十一 那一眼`；`player_first_sleep` 也未进入 `buildEventChoices`，导致睡过梦醒的状态经常未落账，遇到翩翩时兜圈子「说不上认不认识」。
3. **R3 / R4.x / R6 按单轮关键词孤立触发导致跳过整套 Reflection**：
   - `narrative/index.ts` L63-L89 仅当本轮 `playerText` 恰好包含「原计划/停手/报仇/收手」才加载 `ref-r3`，包含「配得上/敬重/大事」才加载 `ref-r6`。玩家在二月十一说「我带你走」时根本不知情，不可能说出这些后台词，于是 `R3`、`R6` 完全没进上下文；下一轮聊出城细节，连 `R4.1` 也被卸载了。

### 修复要求
1. **防八股与通用 NPC 规则全程常驻（所有非 `ooc_question` 正戏回合，含永定门！）**：
   - 统一加载（去除永定门 `else if` 跳过漏洞）：
     - `00_开团与主持手册.md` → `1.6 每个人都在过自己的日子（**而他们会防着你**）`（全节不截断，约 2,600 字）
     - `01_人物.md` → `一、先让这个人判断和行动`、`二、让台词成为交谈`、`三、气口：在哪里把这一轮交给玩家`、`四、动作与旁白：让人在场，让意思有着落`、`六、生成后只检查这些要紧处`（合计约 6,550 字，建议固定排布在上下文前部以利于模型 Prompt Cache 命中）
   - 在 `writer.ts` 的 `writerRules` 中补入 2 句精炼常驻原则：
     - **纯自然汉语**：不得夹杂英文单词或拼音（缓解 GLM `long路` 漂移），避免「信任基础/情绪需求」类分析词与固定情绪动作模板；
     - **背景常识 vs 角色决定区分**：玩家询问开团前四年经历、来京途中见闻、古代日常常识，或以第一人称/括号观察周遭环境（如「我四处观察一下，旁人能听见吗？」）时，主持人应依 `1.2` 与 `4.1` 合理补充并由旁白直接回答，**绝不把环境查问误判为角色当面开口问 NPC，也不拒答推给玩家自己编**。
2. **林翩翩同场/可能相遇场景的完整加载与 Reflection 链路联动**：
   - 触发范围扩大：不仅限于 `courtyard` / `courtyard_outer_wall` / `face_to_face` / `behind_wall`，凡 `mayMeetPianpian(state)` 为 true（如二月十一/十二的 `pox_temple`、`pox_temple_laundry`、`observation_ward`、`clothing_shop` 等）或玩家提及「翩翩/林姑娘/上香/拜神」且当日可能相遇时，均加载：
     - `00_开团与主持手册.md` → `4.2 林翩翩`
     - `01_人物.md` → `一 1649年的起点`、`二 判断这句话触到哪里`、`三 从她眼下的心情接话`（含「那一刻若哭了」与「表达、停点和再接话」）、`ref-continuity`、`五、林翩翩：把实时变化写成眼前的人`
   - **修复 R3 / R4.x / R6 跳步**：
     - 在行动前（`!afterAction`），只要触发「同行/带走/劝留/谈未来/问心事」（`/活下去|舍不得死|想活|跟我走|带你走|同行|出城|离开|为什么非|非得是你|刺杀|打算|计划|将来|以后/`）**或** `state.relationships` 已进入 `offered` / `considering`（说明正在商量去留，跨轮不能卸载！），**必须同时联动加载 `ref-r3` + `ref-r4` + `ref-r41` + `ref-r6`**，并明确提示 Writer：「尚未真正解开 R3/R6 心结前，不可跳过她的顾虑直接爽快答应跟走；也不可在未获说服时跳步提交 `plan_agreed`」。
     - 同样，行动后（`afterAction`）只要 `state.relationships` 处于 `offered` / `considering` 或话题触及去留/病讯/自尊，持续保留对应的 `ref-r42` / `ref-r43` / `ref-r44` + `ref-r6`，避免下轮瞬间卸载。
3. **补齐开局、病相、判定与相认章节**：
   - **永定门阶段（`yongding_gate`）**：加载 `3.3 城中的规则与生活`（含城门、转送与观察规矩）、`4.1 方知宥`（含 `4.1f 知宥的病相和行动`）；
   - **修正 `writer.ts` L52**：把「初十的**脸红**与发热不是已经发现疹子」改为「初十在城门**只有发热、发冷、疲乏体感，外观尚无红痕或疹子**，不得凭空给知宥添加脸红、额头红痕或疹子」；
   - **永定门偷听钩子**：在 `state.location === "yongding_gate" && state.gate_queue && !state.gate_tutorial_used` 且尚未触发偷听时，明确提示 Writer 依 `5.1 第二段` 顺势写出前面高个抱怨、矮个压低声音回话那一两句并留出让玩家决定是否细听的钩子；
   - **判定规则常驻/按需到位**：在 `player_action` 回合（尤其涉及欺瞒、潜逃、硬闯、强行接触、额头抹雪蒙混查验等风险行动时）加载 `2.3 难度怎么定，什么时候才掷`（精简核心或全节），并在 `writer.ts` `sceneGuidance` 中强化：**当玩家采取成败未定且有明显风险的办法（如抹雪蒙混查验、硬闯、突然抱住对方、强行脱身）时，正文必须停在动作即将见分晓的关口、不要直接写成已成功或失败，交由 Stage 2 提议 `ordinary` 判定**；同时在 `prompt-instructions.ts` 允许 Extractor 识别「高风险行动却被 Writer 跳过判定直接写成结果」的场景，必要时打回重拟。
   - **住处与初夜梦境**：客店/住宿/休息场景加载 `3.3 三、住处与登记`；将 `player_first_sleep` 纳入首夜未眠时的合法 `calendar_events` / `event_choices`，并放宽 `feb(10, 20)` 的硬性分钟门槛（只要初十夜或之后真正入睡即可记账，不因时钟停在 18:30 就抛 `The fixed scene has not begun`）；在二月十一/十二 `pox_temple` 遇翩翩时同步加载 `5.3a 二月十一 那一眼` 供相认参考，且若已睡醒（`player_first_sleep` 已成立）明确告知 Writer「方知宥已恢复扬州记忆，当面见到翩翩会立刻认出，不要装作说不上认不认识」。

---

## T3（P0 · 稳定性）：治理「本轮无法落笔」高频宕机与校验过死

### 实测现象
以下三种正常游玩操作均直接触发「本轮无法落笔」（`INVALID_PROPOSAL` 重试耗尽）：
1. 在永定门守卫面前尝试逃跑；
2. 玩家要求「快进到睡觉、对掌柜问题问啥答啥」；
3. 玩家说「明天我们还在这里见面」。

### 源码根因
1. **`player_agency` 误伤玩家已明确授权的简写**：`prompt-instructions.ts` L11 与 `writer.ts` L17 未区分「擅自替玩家作主」和「玩家本轮已明确授权（如『如实回答』『对掌柜问啥答啥』『直接回客栈睡下』）的连贯执行」（原稿 `1.1` L193 & `3.3 三` L545 明确支持日常授权简写），导致 Extractor 频繁返回 `{"writer_issue":"player_agency"}` 连打回 3 次宕机。
2. **逃跑/移动与判定耦合冲突**：玩家尝试逃跑时，Writer 写了逃跑动作，Extractor 常同时产出 `decision` + `left_gate_queue`/`scene_moved`（被 `domain/narrative.ts` L102 拦截），或 Writer 还没判定就直接写逃到官道被判 `unauthorized_transition`，3 次内未收敛。
3. **同轮告别顺序与 `assertVisible` 冲突**：玩家说「明天再见」并分别时，若 Extractor 把 `scene_contact: offstage` 排在 `npc_learned` 之前，会立刻触发 `Knowledge lacks a source`（`domain/narrative.ts` L184）；叠加 T1 的 `assertVisible` 误杀，极易 3 次耗尽。

### 修复要求
1. **校准 `player_agency` 判定边界**：在 `prompt-instructions.ts` 与 `writer.ts` 明确：玩家本轮明确说出「如实回答 / 问啥答啥 / 照常登记 / 回房睡觉」等日常授权时，允许连贯承接至下一个真正需要新决定的节点，**不算 `player_agency` 越界**；禁止 NPC 在玩家说「如实回答」后仍逐条追问无聊细节。
2. **规范事件排序与冲突纠偏**：
   - 在 `extractProposal` 或 `prompt-instructions.ts` 中对同轮内「先聊后离场」的事件做合理排序（如当轮原本同场、末尾才离场时，`npc_learned` / `npc_reflected` 应在 `scene_contact: offstage` 之前结算，或给 Extractor 极清晰的先后顺序纠错指令）；
   - 当逃跑等高风险行动需要判定时，清晰告知 Extractor：先提 `decision` 且令 `events: []`，若只是普通主动退队（未受阻拦）才提 `left_gate_queue`；
   - 排查 `stageLimit = 3` 在「Writer 重写 + Extractor 修复」混合路径下是否过早耗尽（`narrative/index.ts` L650：`attempts.extractor >= stageLimit` 在 Writer 重写一次后并不会清零 `attempts.extractor`，导致重写完正文仅剩 1 次提取机会就宕机！——**应当区分总安全上限与单稿提取重试次数**）。
3. **补充失败诊断可读性（不泄密）**：保留现有对外脱敏原则，确保 `xl_attempts.internal_reason` 完整记录每次重试被拒的规则原因，便于离线排查。

---

## T4（P1 · 逻辑一致性）：修复引擎时钟漂移倒流、CG《礼拜》误吞与相认态解耦

### 实测现象
1. 日期错乱：知宥从「二月十一晚上」经过一夜思考，反而来到了「二月十一上午」；
2. 玩家二月十一/十二在痘神庙上香遇见翩翩，未触发《礼拜》CG（`cg02`/`cg03`）；
3. 方知宥尚未认出翩翩前，系统已经把状态标记为 `identity_known: true` 并让对话框提示「回复林翩翩」。

### 源码根因与修复要求
1. **引擎时钟与正文时间同步（修复日期倒流）**：
   - 根因：普通 `player_action` 回合经常漏报 `story_time_advanced`，导致正文已经推进到傍晚/夜里/过夜，引擎 `calendar.clock` 却停在「二月十一上午」，下一轮系统把滞后的 `二月十一上午` 喂给 Writer 导致时间倒流。
   - 修复：
     - 在 `prompt-instructions.ts` 强化普通回合的时间记账：凡正文出现明确时段推移（如从上午到午后/傍晚/入夜、逛完集市/庙宇、回客栈安歇过夜至次晨），**必须**折算合理 `story_time_advanced` 分钟数使 `calendar.clock` 跟上正文时段（例如入夜约至 20:00、过夜至次日清晨约 +480~600 分钟，仍受 `maxPlayerActionMinutes = 1440` 约束）；
     - 严禁正文自行跳到与当前 `clock` 倒挂的更早时段；必要时增加时段防倒流校验或纠错提示。
2. **修复《礼拜》CG（`cg02` / `cg03`）误吞**：
   - `packages/engine/src/retrieval/scene-chapters.ts` L96：`illustrationsForRequest` 入口正则补充 `上香|烧香|进庙|庙里|礼佛|祈福` 等自然表达（不只匹配 `痘神庙|拜神|礼拜|神像|殿里`）；
   - `packages/engine/src/domain/scene-illustrations.ts` L52-L53：适度放宽 `cg02` / `cg03` 的词面正则（例如 `cg02` 允许「殿内/香案/神前/神像」+「上香/跪/拜/礼拜/祈愿」+「背影/身影/背对」；`cg03` 允许「合掌/合十/持香/低眉/垂目/垂眼」+「侧脸/侧颜/侧面/容颜」），且 `supportsIllustration` 支持跨相邻两句（同一段落内）校验，避免因 Writer 把「神像前跪着」和「看见她的背影」拆成两句话就被静默吞图！
   - 保持现有反剧透红线（`unseen` / `negatedSight` 否定与假设句拦截不变）。
3. **拆分「同场初见」与「已认出」+ 明确待答提问者**：
   - 审查 `domain/calendar.ts` L406：当玩家尚未认出对方时，允许存在不提前暴露真名的当面/问话过渡，或确保已做梦重逢按 `5.3a` 当轮确认相认、未睡初遇在认出前不对外暴露真名；
   - **可选向后兼容契约增强（推荐）**：在 `packages/contracts/src/public.ts` 的 `ResponsePointSchema` 的 `npc_question_pending` 分支增加可选字段 `asker_display_name?: string`（仅在身份已确认时填真实称谓如「守卫」「看院人」「掌柜」「林翩翩」，未辨时填「未知声源」或省略），彻底杜绝前端把掌柜/守卫的提问误显为「回复林翩翩」。

---

## T5（P1 · 体验增强）：OOC 场外问答最小化防剧透 + 自定义目标快进契约

### 实测现象
1. 玩家在场外提问时，主持人过度透露模组手册中的幕后规则与未发生剧情；
2. 玩家希望快进功能支持自填目标时点（如「快进到城门打开」「快进到听到翩翩说话」）。

### 修复要求
1. **OOC 场外问答防剧透隔离**：
   - 在 `narrative/index.ts` 中为 `command_type === "ooc_question"` 走**精简独立检索**：不再把当前地点的全部幕后章节、保证相遇表、Reflection 全文一股脑灌进 `ooc_question` 的 `sources`（仅加载与问题直接相关的公开常识、规则或玩家明确查原作条目时的对应片段）；
   - 在 `writer.ts` 的 `oocRules` 强化原稿 `1.2` L209 规则：**「一次场外提问只答玩家问的那一层。严禁把模组手册里的幕后时间表、未触发事件、角色未说出口的计划、CG 触发条件或后台条款整段透露给玩家。」**
2. **自定义目标快进（向后兼容扩展）**：
   - 在 `packages/contracts/src/public.ts` L118 将 `fast_forward` 负载扩展为：
     ```ts
     payload: z.strictObject({ minutes: positive, until: shortText.optional() })
     ```
     （`until` 可选，完全兼容旧调用）；
   - 在 `writer.ts` 和 `prompt-instructions.ts` 中，当 `fast_forward` 携带 `until`（例如「等到城门打开」「等到天亮」「等到听到翩翩说话」）时，将该停点目标传给 Writer 和 Extractor：**在不超过 `fast_forward_limit_minutes` 的前提下，一旦达成玩家期望的时点/事件，或中途遇到必须由玩家回应的打断，立即停笔并如实记录实际耗费分钟数**。

---

## 验收与回归测试要求（Codex 必须逐项补齐并通过）

请为上述 T1–T5 补齐确定性自动化回归测试（使用真实磁盘 SQLite 与受控 HTTP/固定提案，不依赖付费外网），至少覆盖：
1. **T1 长程记忆与 `assertVisible`**：连续 8+ 回合后，第 1 回合的对话/姓名/次日约定仍完整保留在 Writer 历史与角色记忆中；已公开过的 `npc_learned` 在滚出窗口后不会误触发 `Private narrative material`；换场次日再遇已相认的翩翩仍能承接前日约定。
2. **T2 防八股全程加载 & R3/R4/R6 联动**：
   - 校验永定门开局（`yongding_gate`）、观察院、痘神庙、偏院等**全部非 OOC 场景**均加载 `1.6` 与 `01_人物.md#npc` 一/二/三/四/六节；
   - 校验二月十一说「我带你走」（不含「刺杀/原计划/敬重」字眼）时，上下文同时包含 `ref-r3`、`ref-r4`、`ref-r41`、`ref-r6` 与 `五、林翩翩`，且进入 `offered`/`considering` 后下一轮普通对话不会卸载；
   - 校验永定门提示不含「脸红」误导词，并加载了 `3.3`、`4.1`、`4.1f`；
   - 校验 `player_first_sleep` 可在初十夜正常入账且不再因固定 20:00 门槛误拒。
3. **T3 宕机与事件冲突治理**：
   - 校验「玩家授权简答/睡下」「守卫前逃跑提议判定」「同轮告别记录 `npc_learned` + `offstage`」均能平滑收敛而不因 `attempts.extractor` 跨重试未重置而宕机。
4. **T4 时钟、CG 与提问者**：
   - 校验《礼拜》CG 在输入「去上香」及旁白跨句描写「神像前跪拜 + 背影」时可正常批准 `cg_02` / `cg_03`，同时否定句/想象句仍被严格拦截；
   - 校验 `npc_question_pending`（如新增可选 `asker_display_name`）在未知声源下绝不泄漏真名。
5. **T5 OOC 隔离与 `fast_forward.until`**：
   - 校验 `ooc_question` 不加载幕后剧透章节（如 `3.5 保证相遇表` / `#cg` / Reflection 私密段）；
   - 校验 `fast_forward` 携带 `until` 时通过契约校验、正确注入 Writer，且不破坏原有仅传 `{ minutes }` 的全部既有测试。

### 必跑验收命令（全部退出码 0，并更新 `tests/VERIFICATION.md`）
```powershell
npm run check:fixtures
npm run typecheck
npm test
```
完成后请在 `docs/handoff/CODEX_PLAYTEST_R20_BACKEND_FIX_HANDOFF.md` 底部追加你的改动文件清单与实跑结果，前端组将随即同步适配 UI 并联调出 `v0.6.0`。

---

## 后端验收台账

2026-12-05 完成 T1–T5。远程模型由受控 HTTP 响应替代，回归走真实本地运行时和磁盘 SQLite。客户端打包与设备联调待前端组执行。

| 工作包 | 已验证行为 |
| --- | --- |
| T1 | 近期正文按 32 个已采用回合和约 16,000 字双上限取回。跨夜、换场和长期约定在 35 回合回归中承接。旧存档的公开来源可从本分支已接纳候选恢复。幕后记忆不进入公开快照或小说。 |
| T2 | 通用 NPC 原稿常驻正戏。场景补齐城门规则、判定、偷听钩子、病相与相认。去留商谈及考虑状态持续带入相应的 R3、R4 分段和 R6。首次入睡可在初十傍晚真实入账。 |
| T3 | 支持接续玩家已授权的日常简答与睡下。逃跑先判定，再按实际结果更新队列。同轮告别在记录所知之后离场。整轮最多三稿，每稿有独立的三次提取机会。拒绝原因写入本地诊断。 |
| T4 | 明确的正文时段变化与时钟一同提交。两张《礼拜》可用相邻句中的实际见闻。接触模式与确认身份分开，待答点能提供经核对的公开称呼。 |
| T5 | 场外请求使用最小资料范围。目标快进贯通两阶段，并校验等候时间和已有授权。 |

### 宿主接入变更

- `fast_forward.payload.until?: string` 可选。只传 `minutes` 的调用继续有效。客户端在提交后读取实际停点。
- `npc_question_pending.asker_display_name?: string` 可选。由本轮公开发问者得出。未辨时使用「未知声源」或省略。客户端可通用显示「回复」，以待答点提供的称呼为准。

### 变更文件

- 契约为 `packages/contracts/src/public.ts`、`internal.ts`、`calendar.ts`。
- 运行时和存储为 `packages/engine/src/runtime/jobs.ts` 与 `packages/engine/src/storage/transaction.ts`。
- 领域为 `packages/engine/src/domain/calendar.ts`、`fast-forward-boundary.ts`、`narrative.ts`、`reducer.ts`、`scene-illustrations.ts`、`story-clock.ts`。
- 主持与检索为 `packages/engine/src/narrative/diagnostics.ts`、`event-choices.ts`、`index.ts`、`prompt-instructions.ts`、`turn-preset.ts`、`writer.ts`，以及 `packages/engine/src/retrieval/scene-chapters.ts`、`story-guidance.ts`。
- 回归与验收文档为 `tests/scenarios/playtest-r20.test.ts`、`tests/narrative/g2-illustrations.test.ts`、`tests/narrative/sources.test.ts`、`tests/VERIFICATION.md`、`packages/engine/README.md` 和本交接单。

### 实跑结果

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm run check:fixtures` | 0 | 公开夹具及边界检查通过 |
| `npm run typecheck` | 0 | TypeScript 通过 |
| `npm test` | 0 | 37 文件、473 项通过，含 16 项 R20 磁盘 SQLite 与受控 HTTP 场景回归 |

### 2026-12-05 复查补录

- `domain/narrative.ts` 和 `narrative/index.ts` 将有事件回合的匿名判断延至事件校验后，并保留事件发生前的历史私记和内部术语检查。匿名接触结束也不会解开身份保护。
- `domain/story-clock.ts` 对无显式日期的早时段按跨日核算。若漏记耗时，由提取阶段补记。显式较早日期仍按正文倒流处理。
- `domain/narrative.ts` 的待答称呼可依据概括问句对应的末条对白或正文归属恢复。扩展九类公开角色称谓，并支持从明确的对白说话者推定缺省值。
- `retrieval/story-guidance.ts` 取消城门 4.1f 重复加载，其他地点按病相话题补充。

`tests/scenarios/playtest-r20.test.ts` 更新为 31 项，使用真实磁盘 SQLite 与受控 HTTP。既有待答断言同步覆盖称呼字段，原字段仍为可选。

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm run check:fixtures` | 0 | 公开夹具及边界检查通过 |
| `npm run typecheck` | 0 | TypeScript 通过 |
| `npm test` | 0 | 37 个文件、488 项通过 |
