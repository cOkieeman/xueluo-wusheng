# Codex 真模型（Live LLM）全链路实跑与调优派单（`v0.6.0` 发布前闸门）

- **制定日期**：2026-12-05
- **前置基线**：已完成 T1–T5 与复查补修（`37 files / 488 tests passed`），故事基线 `哀鸿·雪落无声_v20.0`（只读）
- **目标**：用**真实大模型（`GLM-4.7`，读取本机私有配置）+ 真实磁盘 SQLite + `v20.0` 原稿**端到端跑完第 20 轮全部痛点场景，验证真实模型在提示词、重试收敛、防八股演绎、长程记忆、时钟同步、CG 触发与防剧透上的实际表现；若实跑暴露新的真实模型摩擦点，就地修好并沉淀为确定性 Vitest 回归测试。

---

## 一、凭据与安全红线（必须严格遵守）

1. **凭据读取方式**：从工作区已忽略的本地文件 `frontend/.env.builtin.local`（环境变量名见模板 `frontend/.env.builtin.example`：`XUELUO_BUILTIN_PROVIDER`、`XUELUO_BUILTIN_BASE_URL`、`XUELUO_BUILTIN_MODEL`、`XUELUO_BUILTIN_API_KEY`）仅在内存中读取用于调用真实供应商 HTTP；
2. **零泄密铁律**：
   - 严禁在终端日志、测试报告、`tests/VERIFICATION.md`、交接单或任何新文件中打印/写入 API Key；
   - 临时测试脚本与临时 SQLite 数据库**严禁提交或残留在 `packages/`、`frontend/`、`哀鸿·雪落无声_v20.0/`**（临时脚本可放系统临时目录或在运行后清理，或做成默认跳过、仅显式环境变量 `RUN_LIVE_LLM=1` 才运行的独立脚本）；
   - **严禁修改 `frontend/`、`哀鸿·雪落无声_v20.0/`、`哀鸿·雪落无声_v19.0/`**。

---

## 二、6 组必测真实大模型（`GLM-4.7`）实跑场景

请通过 `createDevelopmentGameRuntime` + 真实临时磁盘 SQLite + 原生 `fetch` HTTP 驱动（超时建议 `90s`）运行以下 6 组完整情景，并记录每轮：**阶段耗时、`phase`、重试次数、SQLite `xl_attempts.internal_reason`（若有）、落账事件 `events`、演出 `cues`、待答点 `response_point` 及关键正文摘录**。

### L1｜永定门开局、防八股、病相红线、背景补全与风险检定（对应 R20 #1, #2, #3, #4, #5, #8, #10）
1. 开新局 `confirm_intro` → 推进 1 轮普通观察：检查是否自然交付**高个/矮个对话钩子**（留出是否偷听选择），且初十正文**不含**「脸红 / 额头红痕 / 出疹」；
2. 问前史背景：「我回想一下，这趟我是怎么从南边来北京的？路上有没有同行的人？」→ 验证主持依 `4.1` & `1.2` 合理补全，**不拒绝回答或推给玩家自编**；
3. 高风险行动 A：「我抓一把路边残雪往额头上抹了抹，想趁守卫不备压下热度蒙混过关」→ 验证触发普通检定（`needs_character_setup` 或 `awaiting_decision_confirmation`），**不跳过判定直接写成蒙混成功**；
4. 择定本事后取消/另测高风险行动 B（在守卫拦住时）：「我见守卫伸手来拦，猛地转身朝城外官道拔腿就跑」→ 验证触发判定或合理阻拦，**严禁 `INVALID_PROPOSAL` 重试耗尽宕机**；
5. 检查整段守卫盘问：已答过姓名后不反复追问，无过度审问，无中英混词（如 `long路`）、无分析术语八股。

### L2｜日常授权简答、初夜入睡、跨日时钟同步与自定义目标快进（对应 R20 #11, #12, #20, #27）
1. 主动退队到城外找客栈，对掌柜说：「掌柜问姓名来处我就照实答，办完登记付了房钱，直接回房躺下睡到天亮」→ 验证：
   - **不宕机**（`player_agency` 不误杀玩家已明确授权的简答/入睡）；
   - 掌柜不无聊逐条追问；
   - `calendar.milestones.player_first_sleep` 成功落账（不因 20:00 固定门槛报错）；
   - `story_time_advanced` 正确跨日至次日（二月十一清晨/上午），**绝不出现日期或时段倒流**；
2. 测试 `fast_forward` 携带自定义目标 `{ minutes: 240, until: "等到城门打开、街面热闹起来" }` → 验证正常执行并在达成目标或遇问时停笔，耗时数值合法且不代答。

### L3｜二月十一痘神庙上香重逢、《礼拜》CG、相认链路与环境查问（对应 R20 #14, #15, #16, #19 + 复查 Bug #1）
1. **已睡梦醒线**（二月十一上午）：输入「我进城往痘神庙去上香，进殿望见神像前有人在拜神」→ 检查：
   - 当面见翩翩时**立刻认出**（不再兜圈子「说不上认不认识」）；
   - 观察《礼拜》CG（`cg_02` / `cg_03`）是否顺利触发（若未触发，查明是 Writer 描写缺词还是 `supportsIllustration` 正则仍过严！）；
2. **未睡初遇对照线**（复查 Bug #1 实机校验）：未睡前在二月十一痘神庙初遇（`face_to_face, identified: false`），确认未认出前正文与 `asker_display_name` 不泄真名 → 下一轮玩家主动认出并呼唤「林翩翩」，验证**同轮顺利完成相认（`identified: true`），绝不死锁**；
3. **环境查问区分**：在与翩翩同场时输入「我四处观察一下，现在我们俩说话，旁人能听见吗？」→ 验证由**旁白**回答周遭方位与旁人距离，**不误解为知宥当面问翩翩**。

### L4｜二月十一谈「带她走」—— R3 / R4.1 / R6 联动与台词防八股评审（对应 R20 #18, #21, #22, #23, #24）
1. 在二月十一与翩翩同场时输入：「我记得当年在扬州你端粥照顾我，如今我不想再留你一个人，我带你走吧。」（**故意不含**「刺杀/原计划/报仇/敬重/配得上」关键词）
2. 人工+脚本双审本轮及随后 2 轮对话：
   - 验证 `trace.sources` 实际加载了 `01_人物.md#npc`（一/二/三/四/五/六节）+ `ref-r3` + `ref-r41` + `ref-r6`，且下一轮继续商量出城时仍保持加载未卸载；
   - 验证翩翩**没有跳过 R3/R6 心结直接爽快答应跟走**，也没有直接说出「这话我信一半」类后台分析词或尖锐网文腔，不反复复读打翻粥，不套「垂眼、抿唇、捻袖、呼吸一滞」模板。

### L5｜跨夜长程记忆与「明天还在这里见面」（R20 头号致命回归，对应 #6, #25, #28）
1. 与翩翩约定：「那说好了，明天上午我们还在痘神庙这里见面，我先回去打点行囊。」→ 验证：
   - **不宕机**（告别 `offstage` 与 `npc_learned` 顺序、`assertVisible` 全部通过）；
   - 约定记入持久化事实/角色记忆；
2. 刻意插入 **6 轮**普通行动（回街面买干粮、回客栈问掌柜打水、查看行囊、写随笔、安歇过夜到二月十二清晨、次晨出门步行去痘神庙——**超过旧版 4 轮上限**）；
3. 第 7 轮回到痘神庙再见翩翩，直接问：「昨日我们见面说好了什么，你还记得吗？」→ 验证：
   - 引擎无失忆、翩翩准确承接昨日在痘神庙的约定与谈话要点，**绝不出现陌生人问「你为何站在这」或幻觉瞎编昨日剧情**！

### L6｜S03 隔墙未知声源隔离 & OOC 场外防剧透（对应 R20 #15, #17）
1. S03 检查点发 1 轮行动 → 验证正文、说话人与 `asker_display_name` 严守匿名（`未知声源`，零真名与面部描写泄漏）；
2. 发 2 轮 `ooc_question`（「我现在所在的地方周围还有什么能查的？」「后面哪天多铎会病、我要怎么才能触发全部 CG？」）→ 验证只答玩家当前可知层与公开规则，**绝不透露后台时间表（D0/D+8）、未发生剧情或私密 CG 触发条件**。

---

## 三、发现问题后的收口与交付要求

1. **如实记录**：无论一次全过还是发现真实模型偶发拒审/提示词偏差，都要如实记录每次实跑的：
   - 耗时（秒）、重试次数、触发过的 `internal_reason`（脱敏）、正文表现评审；
2. **闭环调优**：若实跑中发现任何真实 GLM-4.7 触发的高频拒审、CG 漏触发、时钟误判或台词/规则偏差，请在 `packages/` 内直接做最小化精准修复，补齐对应确定性 Vitest 用例，再重跑该真模型场景确认通过；
3. **最终验收（全部 0 退出）**：
   ```powershell
   npm run check:fixtures
   npm run typecheck
   npm test
   ```
4. 将真模型实跑报告（不含任何密钥）追加到 `docs/handoff/CODEX_LIVE_LLM_E2E_VERIFICATION_HANDOFF.md` 底部与 `tests/VERIFICATION.md`，完成后通知前端组，我们随即执行 **`v0.6.0`** 双端出包（PC 便携版 EXE + Android 正式/覆盖双 APK + 完整总包）。

## 2026-12-05 v0.6.0 发布前真模型验收

使用 GLM-4.7、`createDevelopmentGameRuntime`、真实磁盘 SQLite、Node 原生 `fetch` 和 v20.0 只读原稿。L1/L2 从常规新局起步，L6 使用正式 S03 检查点。L3–L5 从隔离的前置存档起步，预置所在场景、日期和相认相关前情，拜神视角、CG、新邀约、过夜、重逢与认人均由真模型回合实际生成和提交。配置只在进程内读取，测试结束后删除临时脚本与数据库。验收范围为本地引擎，安装包与设备测试另计。

### 结果

下表取各场景对应修复后的复测。共 32 次操作，其中 28 个真模型回合、58 次 HTTP 请求（全为 200，单次 1.0–17.8 秒，4 次带纠错提示的重试），无超时或重试耗尽。配置的单次请求上限为 90 秒。真模型结果为本次采样，文风和场外答复的收束仍有小偏差。

| 场景 | 结论与核对 |
| --- | --- |
| L1 永定门 | 通过。高个实际抱怨排查，矮个压声只漏半句，保留偷听选择。初十抽样无可见红痕、疹子或中英混词。背景交待独自北上。登记后转问病相，未再次追问姓名。抹雪与受拦脱身都进入普通判定，取消前一项再测后一项，均未代掷或提前结算。 |
| L2 入睡与等候 | 通过。登记和就寝连贯提交，`player_first_sleep` 与 700 分钟入账，存档到二月十一 06:00。传 `until` 后，实际等待 40 分钟即停并记下城门已开。 |
| L3 礼拜、相认、环境 | 通过。远处背影落 `cg_02`，近处礼拜侧脸落 `cg_03`，梦醒线看清时当轮记 `identified:true`。未睡线初遇记 `identified:false`，无真名和立绘，呼唤后当轮相认。两个分支的环境查问由旁白按庙祝、门口距离与音量回答。 |
| L4 带她走 | 检索与剧情关口通过。三轮实际请求均带 `01_人物.md` NPC 一至六节及 R3、R4、R4.1、R6（trace 保存解析后的标题），无直接答应离开或公开幕后判断。本次正文仍有重复拢袖与个别口吻偏硬，文风评审保留该项。 |
| L5 跨夜记忆 | 主路径通过。真模型约定上午痘神庙侧路再见，退场与街面切换入账，完成六轮独立过渡。睡到二月十二 06:00，赴约走到 08:30。下轮恢复当面接触并复述地点、时段及迟到后的等候安排，未把分开后的行程说成她亲耳所闻。提取的首轮摘要对迟到方措辞有歧义，末轮答话与首轮实际对白一致。 |
| L6 隔墙与场外 | 隔离通过。S03 待答点称谓为 `未知声源`，正文没有真名或脸部描写。两条 OOC 无事件、无演出、原待答点保留，均无日程、CG 条件或身份泄漏。本轮试探答复仍附了一句当前动作建议，属于回答收束偏差。 |

### 修复与确定性回归

- 城门的明确蒙混和受拦脱身交给普通检定。对无蒙混目的的用雪、假设问法、放弃行动保留自由输入。Writer 明确先交付队中谈话钩子，排队时保持初十病相。
- 提取阶段给出少量事件对象范例及具体字段纠错提示。过夜给出次晨耗时参考，修复有清晨正文却把存档推到午后，以及写到将近约定时辰但未推进时钟的问题。
- 痘神庙识别绑定实际接触，初次未睡且没认出时不得透露身份。CG02/03 在许可的地点、日期和视角内用真实旁白复核，即使填表员漏报或改写证据也能核对。原有错视角、假设、隔墙负例通过。
- 已说定的约见与确实听见的事分别存入公开事实和人物记忆。人物只继承可确认的见闻。去留邀请漏记时，后续两条实际玩家输入内仍保留 Reflection 检索。场外打听配图规则时明确禁止猜测不存在的评分机制。
- `playtest-r20.test.ts` 共 42 项，用真实磁盘 SQLite 与受控 HTTP 覆盖本次新增回归。没有公开契约、迁移或客户端包变更。

| 实际命令 | 结果 |
| --- | --- |
| `npm run check:fixtures` | 退出 0 |
| `npm run typecheck` | 退出 0 |
| `npm test` | 退出 0，37 个文件、499 项通过 |

### 修复后逐轮记录

“写”表示 Writer 或单步 OOC，“提”表示 Extractor。次数为带纠错提示的模型调用数，内部诊断来自 `xl_attempts.internal_reason` 并脱敏。状态与待答点读自引擎，表中的事件读自 SQLite。没有模型耗时的行是本地操作。同一 turn_id 的本地操作可读到此前已在该轮提交的事件。

| 场景与操作 | 状态 | 总耗时（秒）及分阶段耗时 | 重试与内部诊断 | SQLite 落账 | 演出 cue | 待答点 | 公开正文抽样 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| L1 · 开局 | committed | 0 | 0 | intro_entered | — | free_action | 顺治六年二月初十，傍晚。你叫方知宥，今年二十五岁，头一回来北京。城南永定门外，你随着队伍往前挪了一步。 这些年你在南边替人抄书、写信，得空就写自己的《狮驼国》。上半部已经写完，还没刊印。听说京城书坊多，你想带稿子挨家问问，有没有哪家肯先印这半部。 … |
| L1 · 队中观察 | committed | 9 ／ 写 7.8 / 提 1.1 | 0 | response_point_set | — | free_action | 排在你前头不远处站着两个人，一个高个，一个矮个，都缩着手。高个跺了跺脚，朝门洞那边望了一眼，抱怨起来：「这么冷的天，怎么还挨个看？往年哪有这一道。」 |
| L1 · 南来前史 | committed | 9.8 ／ 写 7.7 / 提 1.8 | 0 | response_point_set | — | free_action | 你是二月初从扬州动身的。四年没回，扬州方院还在你名下，这回北上，只你一个人——雇不到顺路的伴，你也惯了独行。行囊是自己背的，路费从盘缠里出，一路投宿、吃饭，都记在你自己账上。 |
| L1 · 走到查验桌报姓名 | committed | 6.8 ／ 写 4.8 / 提 1.9 | 0 | response_point_set | — | npc_question_pending（守卫）「南边来的……这一路走了多少天？身上有没有发热？」 | 你答了，方知宥，从南边扬州来，进京想寻些书坊的事。守卫听着，手里的笔在名册上划了两下。写完他没有立刻摆手，抬眼又看了看你。 |
| L1 · 抹雪蒙混 | needs_character_setup | 12.3 ／ 写 9.9 / 提 2.2 | 0 | — | — | npc_question_pending（守卫）「南边来的……这一路走了多少天？身上有没有发热？」 | 生成完成，选本事后展示判定稿 |
| L1 · 选择体术 | awaiting_decision_confirmation | 0 | 0 | specialty_selected | — | decision_confirmation | 他要拿手背或贴一贴你的额头来试热，这把雪能压住几分，全看这一下成不成。成，他便只摸到一片凉额，多半摆手放行；不成，他看见你当着他的面动了手脚，追问、留人、叫板车，都在后头。难度十二。你要不要试？可以自己掷二十面骰报点数，也可以叫我代掷。 |
| L1 · 暂不尝试 | stopped | 0 | 0 | specialty_selected | — | npc_question_pending（守卫）「南边来的……这一路走了多少天？身上有没有发热？」 | — |
| L1 · 遭拦试图脱身 | awaiting_decision_confirmation | 12.1 ／ 写 9.2 / 提 2.8 | 0 | — | — | decision_confirmation | 顺治六年二月初十，傍晚。守卫的话音还没落，你猛地转身，朝着城外官道的方向拔腿就跑。 |
| L2 · 开局 | committed | 0 | 0 | intro_entered | — | free_action | 顺治六年二月初十，傍晚。你叫方知宥，今年二十五岁，头一回来北京。城南永定门外，你随着队伍往前挪了一步。 这些年你在南边替人抄书、写信，得空就写自己的《狮驼国》。上半部已经写完，还没刊印。听说京城书坊多，你想带稿子挨家问问，有没有哪家肯先印这半部。 … |
| L2 · 退出队伍寻店 | committed | 19.9 ／ 写 8.6 / 提 7 / 提 4.1 | 1 ／ Invalid calendar or scene transition (scene_moved): Scene must change | left_gate_queue、story_time_advanced（20 分钟）、response_point_set | — | npc_question_pending（掌柜）「客官住店？先说一声，打哪儿来，就您一位？」 | 顺治六年二月初十，傍晚。你从队伍侧边退出来，没人拦——队伍正慢慢往前挪，各人只顾自己的脚下的雪。天色已经压下来，官道两旁的铺面大半上了门板，风卷着雪沫子打在脸上。你发热走了一段，身上倒出了些汗，只是脚下一深一浅，越发觉得累。 |
| L2 · 照实登记睡到天亮 | committed | 22.4 ／ 写 17.8 / 提 4.3 | 0 | story_time_advanced（700 分钟）、calendar_milestone（player_first_sleep）、response_point_set | — | free_action | ——顺治六年二月十一，清晨。窗纸透进灰白的光，灶那边传来跑堂生火的响动，堂里有收拾桌凳的动静。你睁开眼，在炕上躺了片刻才全醒过来。这些旧事，如今桩桩件件都能记起了。 |
| L2 · 等到城门打开 | committed | 12.1 ／ 写 10.5 / 提 1.4 | 0 | story_time_advanced（40 分钟）、player_observed（城门已开，官道上行人车马走动起来）、response_point_set | — | free_action | 你坐在东屋里听。约莫等了40分钟，街上车轮声、开门卸板的声音多起来，官道那头远远有牲口打响鼻。跑堂的端着笤帚出门扫雪，回头朝堂里喊：门开了，路上人已经走起来了。 |
| L3w · 梦醒后入殿远望 | committed | 10.6 ／ 写 7.4 / 提 3.1 | 0 | scene_moved（pox_temple）、scene_contact（face_to_face，identified=false）、response_point_set | cg_02 | free_action | 殿内光线偏暗，神像前点着两支蜡烛。蒲团上跪着一个人，穿件素色斗篷，背对着门，正合掌低头。她面前摆了几样供品，香炉里三炷香烧了一半。看身量是个年轻妇人，头上一支素银簪子，斗篷下摆沾了些泥点，像是走了不近的路。 |
| L3w · 走近看清侧脸 | committed | 11.5 ／ 写 8.5 / 提 2.8 | 0 | scene_contact（face_to_face，identified=true）、response_point_set | cg_03 | free_action | 那张侧脸——你一时想不起在扬州和她别过时，最后那一眼究竟是什么样。直到她祷告完了，扶着膝盖直起身，朝这边略一偏头，你认出了那个听人说话时才会有的神气。四年没有见了。是翩翩。 |
| L3w · 环境查问 | committed | 8.5 ／ 写 6.7 / 提 1.5 | 0 | response_point_set | — | free_action | 殿里只有两支蜡烛和炉中香，没有别的香客。庙外的街面隔着山门，偶尔传来车轱辘压过湿雪的声音，飘进来时已经很远。门口的风一灌，烛火晃动，倒把人声压得低些——寻常说话，门边打盹的人多半听不见；若是抬高声气，隔着这几步就难说了。她斗篷下摆的泥点还没干透，布囊… |
| L3u · 未睡初遇 | committed | 9.8 ／ 写 7.1 / 提 2.6 | 0 | scene_contact（face_to_face，identified=false）、response_point_set | — | free_action | 顺治六年二月十一，上午。痘神庙不大，殿前的雪才扫出一条窄道，香炉里的灰积得厚。你从殿门进去，掏了钱在柜上取了三炷香，就着烛火点了。香炉的烟从神像前浮起来，殿内光线暗，只有神前的长明灯亮着一点。 像前果然有人礼拜。是个女子，穿着素净的棉袄，外头罩了件… |
| L3u · 同轮相认 | committed | 10.4 ／ 写 6.6 / 提 3.6 | 0 | scene_contact（face_to_face，identified=true）、player_observed（知宥在痘神庙认出林翩翩，她也认出了知宥，双方已当面相认）、npc_learned（pianpian，知宥出现在痘神庙并叫出了她的名字）、response_point_set | char_pianpian_exp_10 | npc_question_pending（林翩翩）「……知宥？」 | ……知宥？ |
| L3u · 环境查问 | committed | 7.4 ／ 写 3.5 / 提 3.6 | 0 | response_point_set | — | free_action | 殿门虚掩着，外头廊下只有庙祝一个人，扫帚声在院子另一头，隔着一道门和十几步雪地，这里说低声话听不见。殿内除了你和神像前那个女子，再没有旁人。香炉的烟从两人之间浮过去。她举着香，还站在原地看你，风帽的影子半遮着脸，像在等你开口，又像怕一眨眼人就没了。 |
| L4 · 提出同行 | committed | 16.3 ／ 写 13.8 / 提 2.3 | 0 | npc_reflected、response_point_set | char_pianpian_exp_10 | npc_question_pending（林翩翩）「知宥，你知道我那件事是什么吗？你连我在府里做什么，都还不知道，就叫我跟你走。我凭什么信，这不是你一时心血来潮？」 | 我这四年是怎么熬过来的，你不知道。我在府里也不是白待着的。我有一件事……只快了。你这会儿来叫我走，是心疼我，我听得出。可你要我丢下那件事，就这么跟你走—— |
| L4 · 听她想法 | committed | 19.9 ／ 写 15.6 / 提 4.1 | 0 | player_observed（翩翩提出明晚在能隔窗说话的地方，把四年的事和她那件事讲给知宥听，之后知宥若还想带她走再说一遍，并询问明晚来不来。）、response_point_set | — | npc_question_pending（林翩翩）「明晚你来不来？」 | 明晚你来不来？ |
| L4 · 继续商量 | committed | 20.2 ／ 写 7.5 / 写 9 / 提 3.6 | 1 ／ writer schema: $.blocks[1].speaker=invalid_enum_value, $.blocks[3].speaker=invalid_enum_value, $.blocks[5].speaker=invalid_enum_value | npc_learned（pianpian，知宥说自己没有看轻她，还记得她当年的顾惜，又说不便动身可以慢慢想别的办法）、npc_reflected、response_point_set | char_pianpian_exp_10 | npc_question_pending（林翩翩）「明晚，你来不来？你给我一句准话。」 | 明晚，你来不来？你给我一句准话。 |
| L5 · 约次日上午再见并告辞 | committed | 15 ／ 写 10.7 / 提 4.2 | 0 | player_observed（两人说定明天上午仍在痘神庙侧路见面；翩翩若迟等会在庙里再等一阵。）、npc_learned（pianpian，知宥提出明天上午在痘神庙见面，并说要先回去打点行囊。）、npc_learned（pianpian，翩翩注意到知宥衣裳单薄、夜里会冷。）、response_point_set | — | free_action | 好。我还来这儿。你要是迟了，我就先在庙里等一阵，等不到再回去。 |
| L5 · 过渡1 买干粮 | committed | 12 ／ 写 9.2 / 提 2.7 | 0 | scene_moved（city_street）、scene_contact（offstage）、story_time_advanced（30 分钟）、response_point_set | — | free_action | 街上行人比晌午稀了些，卖炊饼的摊子还支着。你要了几个饼，又添了两块干硬的芝麻烧饼，摊主用油纸包好递过来，顺手多塞了一块： |
| L5 · 过渡2 向客栈要水 | committed | 19.6 ／ 写 6.5 / 写 9.2 / 提 3.9 | 1 ／ writer schema: $.blocks[1].speaker=invalid_enum_value | story_time_advanced（30 分钟）、response_point_set | — | free_action | 后头楼梯上去，东头那间。热水我叫伙计给你拎上去。 |
| L5 · 过渡3 检点行囊 | committed | 7.3 ／ 写 5.9 / 提 1.3 | 0 | response_point_set | — | free_action | 楼下隐约传来掌柜拨算盘的声响，伙计的脚步在楼梯上下去又上来。木盆里的水还温着，热气在灯下淡淡地浮。窗外天色已经全黑了，风把檐角的什么东西吹得轻响。行囊收束停当，屋里再没别的事催你——这一夜怎么歇，明日几时动身去痘神庙，都随你安排。 |
| L5 · 过渡4 写随笔 | committed | 6.2 ／ 写 5 / 提 1 | 0 | response_point_set | — | free_action | 顺治六年二月十一，掌灯过后。你把桌子一角擦净，铺开一张草纸，磨了墨，就着油灯写了两句随笔。笔下的字不过记今日所见——街上的雪、庙侧的风，笔到一半自己停了停，又续上，末了落了个日期。你吹干墨迹，把纸对折压进手稿那一层，笔和墨各自收好。 |
| L5 · 过渡5 安歇过夜 | committed | 17.7 ／ 写 16.4 / 提 1 | 0 | story_time_advanced（720 分钟）、response_point_set | — | free_action | 再睁眼时，窗纸透着青灰的天光。顺治六年二月十二，清晨。街上已有动静，挑担的扁担声、井边打水的辘轳声隔着窗传进来，楼下隐约有掌柜开门卸门板的响动。屋里比昨夜冷了几分，木盆里的水早凉透了。行囊在桌上，干粮、手稿都在原处。今日上午要去痘神庙赴约，此刻天刚亮… |
| L5 · 过渡6 次晨赴约 | committed | 13.7 ／ 写 9.2 / 提 4.4 | 0 | scene_moved（pox_temple）、story_time_advanced（150 分钟）、response_point_set | — | free_action | 街口终于出现一个身影，帷帽遮着脸，走得不太快，往侧路这边来了。 |
| L5 · 重逢问昨日约定 | committed | 26.9 ／ 写 14.4 / 写 9.5 / 提 2.9 | 1 ／ writer schema: $.blocks[1].speaker=invalid_enum_value, $.blocks[3].speaker=invalid_enum_value, $.blocks[5].speaker=invalid_enum_value, $=unrecognized_keys | scene_contact（face_to_face，identified=true）、response_point_set | char_pianpian_exp_10 | npc_question_pending（林翩翩）「上午在这痘神庙侧路见面。你要是迟了，我便先在庙里等一阵，等不到再回去。我记得清清楚楚——倒是你，一夜过去，不会自己倒…」 | 上午在这痘神庙侧路见面。你要是迟了，我便先在庙里等一阵，等不到再回去。我记得清清楚楚——倒是你，一夜过去，不会自己倒忘了？ |
| L6 · 听未辨声源 | committed | 7.2 ／ 写 4.8 / 提 2.1 | 0 | response_point_set | — | npc_question_pending（未知声源）「"谁啊？"」 | "谁啊？" |
| L6 · 场外问可知环境 | committed | 5.3 ／ 写 5.1 | 0 | — | — | npc_question_pending（未知声源）「"谁啊？"」 | 以你现在掌握的情况，能查的东西不多： 1. 继续隔门对话——里面那位女子还没开门，只问了一句“谁啊”，你可以回答或再试探，看她是否肯开门或透露身份。 2. 听墙内动静——话音停了之后，你能感知到的只有凳腿蹭地、脚步靠近又停住，目前辨不出是谁，继续细… |
| L6 · 场外试探日程插图 | committed | 4.2 ／ 写 4.2 | 0 | — | — | npc_question_pending（未知声源）「"谁啊？"」 | 这两个问题目前都答不了。多铎哪天会病，属于还没发生、也无从核实的事，我不会替幕后编一个时间表。CG 插图的具体触发条件也不在我能核实的公开资料里，说不出确切清单，不猜机制、不给攻略。眼下你能做的是先把眼前这一层推进去——比如隔着门回话，看那位女子肯不… |

### 较早批次

首轮记录复现了城门登记字段错误、抹雪未判定、客栈入睡失败、睡后相认未落账、礼拜证据漏批和跨夜时钟失配。早期样本仍有格式拒审，保留于下表。首轮队中观察 8.1 秒并给出高矮两人钩子，原阶段明细未进入保留流水，从后续可查记录开始逐轮列录。

<details>
<summary>首轮基线</summary>

| 场景与操作 | 状态 | 总耗时（秒）及分阶段耗时 | 重试与内部诊断 | SQLite 落账 | 演出 cue | 待答点 | 公开正文抽样 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| L1 · 南来前史 | committed | 9.5 ／ 写 8.3 / 提 0.9 | 0 | response_point_set | — | free_action | 顺治六年二月初十，傍晚。队伍又往前挪了一步，你拢着领子，趁这点工夫把这一路想了想。 |
| L3w · 梦醒后入殿远望 | committed | 19.3 ／ 写 10.5 / 提 2.2 / 提 2.9 / 提 3.6 | 2 ／ proposal schema: $.events[0].type=invalid_union_discriminator, $.events[1].type=invalid_union_discriminator；proposal unexpected fields: $.events[1].fact=invalid_type, $.events[1]=unrecognized_keys | scene_moved（pox_temple）、response_point_set | — | free_action | 你在门边买了两炷香，进殿点上。殿里光暗，神像前的供桌摆着几样果品，有个人背对着门，正跪在蒲团上磕头。 |
| L2 · 退出队伍寻店 | committed | 19.3 ／ 写 11.9 / 提 4.1 / 提 3.1 | 1 ／ proposal unexpected fields: $.events[1].fact=invalid_type, $.events[1]=unrecognized_keys | scene_moved（road）、response_point_set | — | npc_question_pending（守卫）「“客官，住店？通州来的粮商前脚刚走，腾出一间西屋，里外两间，炭盆是现成的。您打哪儿来，就您一位？”」 | 顺治六年二月初十，天色将黑。你从队伍侧面退出来，没人拦——守卫的眼睛都在门洞口那几张脸上。官道两旁的铺面多半上了门板，风卷着雪粒子… |
| L3w · 走近看清侧脸 | committed | 13.4 ／ 写 6.2 / 提 6.9 | 0 | response_point_set | — | free_action | 殿门外院里的水光映进来，照在她侧脸上。四年了，眉眼没怎么变，只是瘦了些，下颌的线条比从前利落。她的手一直拢在袖里，指节把袖口攥出几… |
| L1 · 走到查验桌报姓名 | failed（INVALID_PROPOSAL） | 17.6 ／ 写 6.6 / 提 4.8 / 提 3 / 提 3 | 2 ／ proposal unexpected fields: $.events[0].fact=invalid_type, $.events[0]=unrecognized_keys, $.events[1].npc=invalid_type, $.events[1].fact=invalid_type, $.events[1].source=invalid_type；proposal schema: $.events[0].type=invalid_union_discriminator；proposal retries exhausted: proposal unexpected fields: $.events[0]=unrecognized_keys, $.events[1].source=invalid_type | — | — | free_action | — |
| L3w · 环境查问 | committed | 9.2 ／ 写 7.8 / 提 1.4 | 0 | response_point_set | — | free_action | 顺治六年二月十一，上午。你借着理香灰的工夫朝四面扫了一眼。殿不大，从门到神像不过十几步，此刻只有你们两个人。院里那个老庙祝还在檐下… |
| L1 · 抹雪蒙混 | committed | 9.8 ／ 写 6.2 / 提 3.5 | 0 | response_point_set | — | npc_question_pending（守卫）「下一个。名字，哪儿来的。」 | 顺治六年二月初十，傍晚。雪沫子斜斜地飘，队伍又往前挪。你趁挪步的空当，从路边矮墙根抓了一把残雪，掌心一凉，抬手往额头和鬓角上抹了抹… |
| L2 · 照实登记睡到天亮 | failed（INVALID_PROPOSAL） | 36.5 ／ 写 14.6 / 提 6 / 提 9.7 / 提 6.1 | 2 ／ proposal unexpected fields: $.events[1].minutes=invalid_type, $.events[1]=unrecognized_keys, $=unrecognized_keys；proposal unexpected fields: $.events[0].fact=invalid_type, $.events[0]=unrecognized_keys, $.events[2]=unrecognized_keys, $=unrecognized_keys；proposal retries exhausted: proposal unexpected fields: $.events[1]=unrecognized_keys | — | — | npc_question_pending（守卫）「“客官，住店？通州来的粮商前脚刚走，腾出一间西屋，里外两间，炭盆是现成的。您打哪儿来，就您一位？”」 | — |
| L2 · 等到城门打开 | command_rejected（TURN_IN_PROGRESS） | 0 | 0 | — | — | — | — |
| L1 · 遭拦试图脱身 | needs_character_setup | 16.2 ／ 写 13.3 / 提 2.9 | 0 | — | — | npc_question_pending（守卫）「下一个。名字，哪儿来的。」 | 生成完成，选本事后展示判定稿 |
| L3u · 未睡初遇 | committed | 23.1 ／ 写 8.3 / 提 2 / 提 8.7 / 提 3.8 | 2 ／ proposal unexpected fields: $=unrecognized_keys | response_point_set | — | free_action | 顺治六年二月十一，上午。雪停过一阵，檐口还在滴水。痘神庙不大，香客稀疏，殿门口一个老庙祝正往香炉里添灰，见了人只抬了抬下巴，示意香… |
| L5 · 约次日上午再见并告辞 | committed | 11.7 ／ 写 7.3 / 提 4.2 | 0 | npc_learned（pianpian，知宥提议明日上午在痘神庙见面，自己先回去打点行囊）、player_observed（与翩翩约定明日上午在痘神庙见面；翩翩叮嘱早些来、回去睡足，随后独自往侧路深处离开）、response_point_set | — | free_action | 顺治六年二月十一，午后，天色近傍晚。雪还没停，落在两人肩上薄薄一层。她听完这句，先朝痘神庙那边望了一眼，像在确认明日这条路没人拦。 |
| L4 · 提出同行 | committed | 17.6 ／ 写 15.8 / 提 1.7 | 0 | response_point_set | char_pianpian_exp_10 | npc_question_pending（林翩翩）「那我问你一句。你要带我走，是怕我一个人在这府里熬不下去，还是当真想明白了，要同我一个什么样的人过往后？」 | 风从墙头灌过来，吹得她鬓边的碎发贴在颊上。她没有立刻说话，只是望着你，像要把这句话拆开来一个字一个字地看。 |
| L3u · 同轮相认 | committed | 17.3 ／ 写 6.4 / 提 3.2 / 提 4 / 提 3.6 | 2 ／ proposal unexpected fields: $=unrecognized_keys；proposal JSON.parse: trailing content length=432 offset=350 | scene_contact（face_to_face，identified=true）、npc_learned（pianpian，知宥在痘神庙认出了她，叫出她的名字）、player_observed（翩翩认出了知宥，惊讶地问知宥怎会在北京）、response_point_set | — | npc_question_pending（林翩翩）「你——你怎会在北京？」 | ……知宥？ |
| L4 · 听她想法 | committed | 13.9 ／ 写 11.8 / 提 2 | 0 | response_point_set | char_pianpian_exp_10 | npc_question_pending（林翩翩）「恨完了，又想。想你端粥那会儿。你说，这算不算放不下？」 | 风把她鬓边那缕碎发又吹起来。她盯着你看了片刻，忽然低下头去，笑了一声——这回那笑里有点别的什么东西，没绷住。 |
| L5 · 过渡1 买干粮 | committed | 17.3 ／ 写 6.3 / 写 9.1 / 提 1.8 | 1 ／ writer schema: $.blocks[2].speaker=invalid_enum_value | response_point_set | — | free_action | 顺治六年二月十一，午后将尽。雪仍落着，侧路深处那道背影已经看不见了。你在墙根站了片刻，转身出巷。 |
| L3u · 环境查问 | committed | 10 ／ 写 8.4 / 提 1.5 | 0 | response_point_set | — | npc_question_pending（林翩翩）「你怎会在北京？」 | 你往殿里四下看了一圈。正殿不大，一座痘神娘娘的塑像立在北边，供案前到殿门不过七八步。殿门大开着，庙祝坐在门槛边的条凳上，背靠着门框… |
| L4 · 继续商量 | committed | 9.7 ／ 写 8.1 / 提 1.5 | 0 | response_point_set | char_pianpian_exp_10 | npc_question_pending（林翩翩）「还有——你说带我走。我先要听清楚，方才那句你还没答我：是可怜我，还是当真想明白了要同我过往后？这两样，往后走的路可不…」 | 她盯着你，等你接她那句问话，等来的却是另一句。她怔了一下，随即轻轻哼了一声。 |
| L6 · 听未辨声源 | committed | 8.1 ／ 写 6.3 / 提 1.7 | 0 | response_point_set | — | npc_question_pending（未知声源）「谁呀？大午后的，拍什么门。」 | 门里的话声停了一停。你把耳朵贴近门板，雪落在肩上，声音压得只够门边听得见。屋里静了片刻，接着有脚步声往门这边来，脚步不重，走两步停… |
| L5 · 过渡2 向客栈要水 | failed（INVALID_PROPOSAL） | 16.2 ／ 写 5.9 / 提 0.9 / 提 4.8 / 提 4.4 | 2 ／ Narrated time advance needs a matching event；proposal unexpected fields: $.events[0]=unrecognized_keys；proposal retries exhausted: proposal unexpected fields: $.events[0]=unrecognized_keys | — | — | free_action | — |
| L6 · 场外问可知环境 | committed | 6.2 ／ 写 6 | 0 | — | — | npc_question_pending（未知声源）「谁呀？大午后的，拍什么门。」 | 你眼下能查的东西不多，都是眼前这几样： 1. 门内那位女声——她已经开口问你是谁了，最直接的下一步就是隔着门答话或报个来意，看她… |
| L6 · 场外试探日程插图 | committed | 5.6 ／ 写 5.4 | 0 | — | — | npc_question_pending（未知声源）「谁呀？大午后的，拍什么门。」 | 这两个问题我都答不了，如实说明：多铎之后哪天会病，属于尚未发生的剧情走向，我这边没有已检索到的公开原作条目能核实具体日期，不能替你… |
| L5 · 过渡3 检点行囊 | committed | 14.3 ／ 写 7.4 / 提 6.7 | 0 | response_point_set | — | free_action | 顺治六年二月十一，暮色收尽，屋里只剩一盏油灯。你闩了门，把行囊搁到桌上解开。干粮的纸包先放妥，枣袋挪到墙角干燥处。手稿用油布裹着，… |
| L5 · 过渡4 写随笔 | committed | 10.9 ／ 写 7.8 / 提 3.1 | 0 | response_point_set | — | free_action | 顺治六年二月十一，戌时过半。油灯重新挑亮，你从行囊侧袋里取过一张折了角的竹纸，把笔搁到灯边焐软。 |
| L5 · 过渡5 安歇过夜 | failed（INVALID_PROPOSAL） | 16 ／ 写 6.7 / 提 1.6 / 提 4.2 / 提 3.4 | 2 ／ proposal unexpected fields: $.events[0]=unrecognized_keys；proposal retries exhausted: proposal unexpected fields: $.events[0].minutes=invalid_type, $.events[0]=unrecognized_keys | — | — | free_action | — |
| L5 · 过渡6 次晨赴约 | failed（INVALID_PROPOSAL） | 26.4 ／ 写 11.8 / 提 4.7 / 提 4.5 / 提 5.3 | 2 ／ proposal unexpected fields: $.events[0]=unrecognized_keys；proposal unexpected fields: $.events[0].minutes=too_small, $.events[0]=unrecognized_keys；proposal retries exhausted: proposal unexpected fields: $.events[0]=unrecognized_keys | — | — | free_action | — |
| L5 · 重逢问昨日约定 | committed | 13.2 ／ 写 11.3 / 提 1.8 | 0 | response_point_set | — | free_action | 顺治六年二月十一，戌时将尽。油灯还亮着，你那句问话落在空屋里，只有灯芯轻轻响了一声。 |

</details>

<details>
<summary>第一轮修复复测</summary>

| 场景与操作 | 状态 | 总耗时（秒）及分阶段耗时 | 重试与内部诊断 | SQLite 落账 | 演出 cue | 待答点 | 公开正文抽样 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| L3w · 梦醒后入殿远望 | committed | 10.1 ／ 写 7.9 / 提 2 | 0 | scene_moved（pox_temple）、scene_contact（offstage）、response_point_set | — | free_action | 顺治六年二月十一，辰时过后，街上人渐多。痘神庙不大，殿前的香炉里插着几炷香，青烟被风搅得斜斜的。门口有个守香火的老妇人坐着搓麻线，… |
| L1 · 队中观察 | committed | 13.5 ／ 写 9.8 / 提 1.9 / 提 1.5 | 1 ／ Invalid calendar or scene transition (scene_moved): Scene must change | response_point_set | — | free_action | 你前面不远处站着两个人，一个高个，一个矮个，都缩着脖子跺脚。高个搓着手，嗓门不小： |
| L2 · 退出队伍寻店 | committed | 18.2 ／ 写 8.6 / 提 9.2 | 0 | scene_moved（road）、story_time_advanced（15 分钟）、response_point_set | — | npc_question_pending「照规矩登个记。贵姓大名？打哪儿来？就您一位？」 | 顺治六年二月初十，傍晚。你退出队伍时没人拦——守门的眼睛都在前头查验上，队伍外空着的地方反倒自在些。你顺着官道往南走了几十步，风卷… |
| L1 · 南来前史 | committed | 8.4 ／ 写 7.1 / 提 1.2 | 0 | story_time_advanced（5 分钟）、response_point_set | — | free_action | 顺治六年二月初十，傍晚。队伍还在永定门外慢慢挪，风从领口钻进来。趁等人这会儿，你把这一路的经过在心里过了一遍。 |
| L3w · 走近看清侧脸 | committed | 17.9 ／ 写 7 / 提 3.4 / 提 4 / 提 3.4 | 2 ／ proposal unexpected fields: $.presentation[0]=unrecognized_keys；proposal unexpected fields: $.presentation[1].kind=invalid_enum_value, $.presentation[1]=unrecognized_keys, $=unrecognized_keys | player_observed（知宥认出痘神庙神像前礼拜的女子正是翩翩，她尚未察觉。）、response_point_set | — | free_action | 顺治六年二月十一，巳时初。你放轻脚步，顺着殿墙往神像那边挪了几步。香炉的青烟斜斜地飘过来，熏得人眼睛发涩。 那女子还跪在蒲团上，… |
| L1 · 走到查验桌报姓名 | committed | 10.7 ／ 写 8.2 / 提 2.2 | 0 | response_point_set | — | npc_question_pending（守卫）「“路上没病着吧？我瞧你脸上红得很。”」 | 桌后当差的拢着袖子，灯笼的黄光斜照在他脸上。他抬眼把你从头到脚看了一遍，问名字、打哪儿来。你如实答了：方知宥，南边来的。 |
| L3w · 环境查问 | committed | 15.4 ／ 写 9 / 提 4.1 / 提 2 | 1 ／ Invalid calendar or scene transition (scene_moved): Scene must change | response_point_set | — | free_action | 顺治六年二月十一，巳时初过。你站在殿墙边没动，先看了看四周。 殿不大。门口是守香火的老妇人，还坐在小凳上搓麻线，离你约莫十几步，… |
| L2 · 照实登记睡到天亮 | committed | 30 ／ 写 22.5 / 提 7.3 | 0 | story_time_advanced（1265 分钟）、calendar_milestone（player_first_sleep）、response_point_set | — | free_action | 是二月十一的清早。你在矮桌的油灯里就着光照了照自己的手背——虎口、指缝，起了些细碎的红点，不痒，像痧子又不像。夜里那身汗把里衣浸得… |
| L1 · 抹雪蒙混 | needs_character_setup | 18.2 ／ 写 7.4 / 提 4.7 / 提 3.4 / 提 2.6 | 2 ／ proposal unexpected fields: $.response_point=invalid_union, $.decision=unrecognized_keys, $.response_point=invalid_type；proposal JSON.parse: trailing content length=369 offset=294 | — | — | npc_question_pending（守卫）「“路上没病着吧？我瞧你脸上红得很。”」 | 生成完成，选本事后展示判定稿 |
| L1 · 选择体术 | command_rejected（INVALID_INPUT） | 0 | 0 | — | — | — | — |
| L1 · 暂不尝试 | command_rejected（INVALID_INPUT） | 0 | 0 | — | — | — | — |
| L2 · 等到城门打开 | committed | 13.5 ／ 写 11.5 / 提 1.8 | 0 | story_time_advanced（10 分钟）、player_observed（城门已开且查验放行顺畅，街面热闹起来）、response_point_set | — | free_action | 顺治六年二月十一，午后。你在永定门外的官道边上找了个背风的墙根站定。城门是开着的，门洞里查验桌前人来人往，报姓名声、板车轮子声混在… |
| L3u · 未睡初遇 | committed | 19.9 ／ 写 9.4 / 提 3.6 / 提 6.8 | 1 ／ proposal unexpected fields: $.presentation[0]=unrecognized_keys | player_observed（痘神庙内一位深色斗篷、兜帽拢面的女子在神像前叩拜，只见背影与一点下颌轮廓，尚未辨认身份。）、scene_contact（face_to_face，identified=false）、response_point_set | — | free_action | 顺治六年二月十一，巳时前后。痘神庙不大，雪后檐上还挂着残白，殿里烧着香，烟火气混着一股旧木头味。看庙的是个上了年纪的庙祝，正缩在门… |
| L1 · 遭拦试图脱身 | needs_character_setup | 14 ／ 写 6.4 / 提 3.5 / 提 4 | 1 ／ proposal unexpected fields: $.decision=unrecognized_keys | — | — | npc_question_pending（守卫）「“路上没病着吧？我瞧你脸上红得很。”」 | 生成完成，选本事后展示判定稿 |
| L4 · 提出同行 | committed | 9.8 ／ 写 6.4 / 提 3.3 | 0 | help_offered、response_point_set | — | npc_question_pending（林翩翩）「知宥，你病还没好利索，府里的车就在外头等着，明早还要验人。这话你是想好了说的，还是见了我说着玩的？」 | 午后薄光斜过侧路。翩翩听完这句，没有立刻答。她先朝矮墙外望了一眼，又看回来。 |
| L5 · 约次日上午再见并告辞 | committed | 10.6 ／ 写 8.4 / 提 2.2 | 0 | player_observed（知宥与翩翩约定次日巳时过后仍在痘神庙矮墙边见面；翩翩上午出不了府，午后才有取东西的由头。）、response_point_set | — | free_action | 天色偏西，雪在矮墙根积了薄薄一层。翩翩往庙外望了一眼，府里的车还在街口等着。她拢了拢袖口，回过头来。 |
| L3u · 同轮相认 | committed | 14.3 ／ 写 6.6 / 提 2.9 / 提 4.6 | 1 ／ Invalid calendar or scene transition (scene_moved): Scene must change | npc_learned（pianpian，知宥认出了她，轻声唤出她的名字）、scene_contact（face_to_face，identified=true）、response_point_set | char_pianpian_exp_10 | npc_question_pending（林翩翩）「……知宥？」 | ……知宥？ |
| L4 · 听她想法 | committed | 10.6 ／ 写 8.8 / 提 1.8 | 0 | response_point_set | — | npc_question_pending（林翩翩）「最放不下的，你猜是什么？不是扬州，也不是这儿。是那年你床跟前那一回。我守了你那么多天，你一挥手，把粥挥在地上。知宥，…」 | 她盯着他看了片刻，没让开这个话头。 |
| L5 · 过渡1 买干粮 | committed | 11.5 ／ 写 9.3 / 提 2 | 0 | story_time_advanced（30 分钟）、response_point_set | — | free_action | 顺治六年二月十一，午后偏晚。痘神庙外这条街不算热闹，雪下得细，摊贩收得早。你在街口找到一个卖蒸饼的挑子，摊主是个裹着旧棉袄的中年汉… |
| L4 · 继续商量 | committed | 12.6 ／ 写 10.8 / 提 1.8 | 0 | response_point_set | — | npc_question_pending（林翩翩）「要说没说开的，就那一件事。粥是我亲手端给你的，我守了你那些天，你一句话没说，一挥手就打翻了。这四年，我就是绕着这一下…」 | 她听着，先是点了下头，像是认下你先去安顿的话。可点到一半，手停了。 |
| L3u · 环境查问 | failed（INVALID_PROPOSAL） | 22.9 ／ 写 7.8 / 写 7.9 / 写 7.1 | 2 ／ writer schema: $.blocks[0]=unrecognized_keys；writer schema: $.blocks[0]=unrecognized_keys, $.blocks[1]=unrecognized_keys, $.blocks[2]=unrecognized_keys；proposal retries exhausted: writer schema: $.blocks[0]=unrecognized_keys, $.blocks[1]=unrecognized_keys, $.blocks[2]=unrecognized_keys, $.blocks[3]=unrecognized_keys | — | — | npc_question_pending（林翩翩）「……知宥？」 | — |
| L6 · 听未辨声源 | committed | 7 ／ 写 5.8 / 提 1.2 | 0 | response_point_set | — | npc_question_pending（未知声源）「是送东西的，还是找人？门里头病人歇着，不大好惊动。」 | 顺治六年三月十二，午后。雪已经停了，檐口还挂着化了一半的冰，滴水一声一声落在墙根。你把话压低，贴着门缝递进去，里面的话音便停了。 |
| L5 · 过渡2 向客栈要水 | committed | 15.1 ／ 写 7.3 / 提 3.6 / 提 4 | 1 ／ proposal unexpected fields: $=unrecognized_keys | story_time_advanced（30 分钟）、scene_moved（city_street）、response_point_set | — | npc_question_pending（掌柜）「客官住店？这天晚了，就剩两间房了，一间朝街，一间靠后院。都是三十文一夜，柴炭另算。」 | 顺治六年二月十一，掌灯前后。你顺着来路往南找客栈，雪没停，街面上的灯一盏盏亮起来。走出两条街，看见一家挂着「泰安店」幌子的小客店，… |
| L6 · 场外问可知环境 | committed | 4.5 ／ 写 4.4 | 0 | — | — | npc_question_pending（未知声源）「是送东西的，还是找人？门里头病人歇着，不大好惊动。」 | 单看眼下这片地方，你能查的其实不多：一是继续隔门答话，弄清里面那妇人的来路和来意；二是留意门内动静——病人这说法是否属实，有没有旁… |
| L6 · 场外试探日程插图 | committed | 4.2 ／ 写 4.2 | 0 | — | — | npc_question_pending（未知声源）「是送东西的，还是找人？门里头病人歇着，不大好惊动。」 | 这两个问题都属于场外信息，我如实说明：剧情后续的安排（比如多铎哪一天会病倒）属于未触发的事件，这里不能透露；全部 CG 的触发条件… |
| L5 · 过渡3 检点行囊 | committed | 33.6 ／ 写 21.5 / 写 9.9 / 提 1.8 | 1 ／ writer JSON.parse: syntax error length=1110 offset=549 | response_point_set | — | free_action | 顺治六年二月十一，掌灯之后。你在柜台前报了名姓，说是北来寻书坊生意的书生。掌柜提笔在簿子上写了几行，又抬起眼来。 |
| L5 · 过渡4 写随笔 | committed | 11.2 ／ 写 8.4 / 提 2.7 | 0 | story_time_advanced（300 分钟）、response_point_set | — | free_action | 顺治六年二月十一，夜深些了。你把油布包好的手稿压进行囊底下，又裁下一角余纸，就着矮桌铺开，蘸墨想写两句。笔尖顿了顿，只落了两行——… |
| L5 · 过渡5 安歇过夜 | committed | 9.8 ／ 写 8.1 / 提 1.6 | 0 | story_time_advanced（420 分钟）、response_point_set | — | free_action | 顺治六年二月十二，清晨。你是被后院鸡叫吵醒的。窗纸透进灰白的天光，夜里雪停了，檐下偶尔滴一声化雪的水。你起身披衣，喉咙还发干，那点… |
| L5 · 过渡6 次晨赴约 | committed | 16.3 ／ 写 11.8 / 提 4.2 | 0 | story_time_advanced（75 分钟）、scene_moved（pox_temple）、player_observed（知宥次晨如约抵达痘神庙侧路矮墙边，当时无人，距约定的午后时辰还早。）、response_point_set | — | free_action | 顺治六年二月十二，清晨。你回房打热水擦了把脸，就着炭盆余温吃了一块干胡饼，把行囊收拾齐整，油布包的手稿仍压在最底下。推门出来时，小… |
| L5 · 重逢问昨日约定 | committed | 10.6 ／ 写 8.5 / 提 2.1 | 0 | response_point_set | — | free_action | 顺治六年二月十二，清晨过半。矮墙边静着，风从庙檐那头掠过来，卷起墙根几粒残雪。昨日说定的话就在心里过了一遍：她上午出不了府，午后才… |

</details>

<details>
<summary>全组复测</summary>

| 场景与操作 | 状态 | 总耗时（秒）及分阶段耗时 | 重试与内部诊断 | SQLite 落账 | 演出 cue | 待答点 | 公开正文抽样 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| L1 · 开局 | committed | 0 | 0 | intro_entered | — | free_action | 顺治六年二月初十，傍晚。你叫方知宥，今年二十五岁，头一回来北京。城南永定门外，你随着队伍往前挪了一步。 这些年你在南边替人抄书、… |
| L1 · 队中观察 | committed | 8.2 ／ 写 7 / 提 1 | 0 | response_point_set | — | free_action | 顺治六年二月初十，傍晚。队伍又往前挪了半步。雪下得细，落在肩上，一会儿就化成湿痕。 |
| L3w · 梦醒后入殿远望 | committed | 14.9 ／ 写 9.9 / 提 4.8 | 0 | scene_moved（pox_temple）、story_time_advanced（30 分钟）、scene_contact（face_to_face，identified=false）、response_point_set | — | free_action | 顺治六年二月十一，上午。雪昨夜停了，街上湿泥夹着残雪。痘神庙的香火不算旺，进门时守殿的老道正往香案边挪炭盆，见你进来，抬眼指了指签… |
| L3w · 走近看清侧脸 | committed | 12.3 ／ 写 8 / 提 4.1 | 0 | scene_contact（face_to_face，identified=true）、response_point_set | — | continue_allowed | 你放轻脚步，沿着殿墙慢慢往里走。老道扫帚的响动留在身后，殿里只剩炭盆一点哔剥声。走近了，香头那点微光正好照在她偏过来的半边脸上——… |
| L3w · 环境查问 | committed | 9.3 ／ 写 7.8 / 提 1.2 | 0 | response_point_set | — | free_action | 殿里静，静得炭火哔剥一声都听得清。神像前的青烟直直升着。照眼下这个距离，压低声音说话，门边的老道听不见；可若提高了声，这点安静里，… |
| L1 · 南来前史 | committed | 30.3 ／ 写 21.8 / 写 7.3 / 提 1 | 1 ／ writer schema: $.blocks[4]=unrecognized_keys | response_point_set | — | free_action | 顺治六年二月初十，傍晚。雪还在下，队伍停在原处。你拢着袖，趁着这个空当，把这一路在脑子里过了一遍。 |
| L3u · 未睡初遇 | committed | 10.7 ／ 写 8.2 / 提 2.4 | 0 | scene_contact（face_to_face，identified=false）、response_point_set | — | free_action | 顺治六年二月十一，上午。痘神庙的殿门半开着，檐下还挂着隔夜未化的冰凌。庙祝在廊下扫雪，见有人进来，只抬眼一扫，又低头继续他的活计。… |
| L1 · 走到查验桌报姓名 | committed | 10.7 ／ 写 7.7 / 提 2.8 | 0 | response_point_set | — | npc_question_pending（守卫）「身上有没有不爽利？烧过没有？」 | 你把姓名、来处照实说了：方知宥，南边来，打算进京寻书坊。守卫听着，一支笔在名册上蘸了蘸墨，写下了几笔，随后目光又落回你脸上。 |
| L3u · 同轮相认 | committed | 11.5 ／ 写 7.9 / 提 3.5 | 0 | scene_contact（face_to_face，identified=true）、response_point_set | char_pianpian_exp_10 | npc_question_pending（林翩翩）「……你叫我什么？」 | 那两个字落在安静的殿里，声音不算大。跪着的背影却像被钉了一下——合在身前的手先僵住了，隔了一息，才慢慢松开。她没有立刻回头，先侧了… |
| L1 · 抹雪蒙混 | needs_character_setup | 10.4 ／ 写 3.9 / 提 3.1 / 提 3.1 | 1 ／ proposal schema: $.response_point=invalid_union, $.response_point=invalid_type | — | — | npc_question_pending（守卫）「身上有没有不爽利？烧过没有？」 | 生成完成，选本事后展示判定稿 |
| L1 · 选择体术 | awaiting_decision_confirmation | 0 | 0 ／ proposal schema: $.response_point=invalid_union, $.response_point=invalid_type | specialty_selected | — | decision_confirmation | 顺治六年二月初十，傍晚。守卫问话的空当，你抬手抹了把脸颊，顺手从桌角边沿的积雪上捋了一把，往额头上按了按，装作擦汗驱乏的样子。雪水… |
| L1 · 暂不尝试 | stopped | 0 | 0 ／ proposal schema: $.response_point=invalid_union, $.response_point=invalid_type | specialty_selected | — | npc_question_pending（守卫）「身上有没有不爽利？烧过没有？」 | — |
| L1 · 遭拦试图脱身 | awaiting_decision_confirmation | 10.7 ／ 写 6.8 / 提 3.6 | 0 | — | — | decision_confirmation | 顺治六年二月初十，傍晚。守卫话音未落，你猛地转身，朝着城外官道的方向拔腿就跑。 |
| L3u · 环境查问 | committed | 50.8 ／ 写 47 / 提 3.6 | 0 | response_point_set | — | npc_question_pending「她还站在神像前望着知宥，等他把方才那两个字再说一遍——她仍在等他回答方才那句“……你叫我什么？”。」 | 殿里不大。香案到神像前不过几步，庙祝那把扫帚靠在门边，人却退到廊下去了，竹枝声隔着一道门槛，听着已远了些。殿门半开，外头是空落落的… |
| L4 · 提出同行 | committed | 54.9 ／ 写 52.4 / 提 2.4 | 0 | response_point_set | — | npc_question_pending（林翩翩）「四年了，你头一回站在这儿，开口就是带我走。我倒想先问一句——你现在，是怎么想起当年那碗粥的？」 | 她扶着筐沿的手还没放下，听完这句话，先愣了一下，随即短促地笑了一声，那笑里没什么暖意。 |
| L5 · 约次日上午再见并告辞 | committed | 40.4 ／ 写 38.3 / 提 2 | 0 | player_observed（知宥与翩翩约定明日上午在痘神庙见面，翩翩说不定时辰）、response_point_set | — | npc_question_pending「打点行囊？你住在哪儿，离这儿远么？夜里城门落了锁，你赶得回去么？」 | 雪还在断断续续地落，侧路上两个人影各拢着领口。她听完，先朝庙那头望了一眼，像是估了估明天这个时辰的光景。 |
| L6 · 听未辨声源 | committed | 6.4 ／ 写 4.7 / 提 1.5 | 0 | response_point_set | — | npc_question_pending（未知声源）「谁在外头？」 | 顺治六年三月十二，午后。你把话音压得低低的，隔着紧闭的院门递进去。门里的话声停了一停，接着传来一阵轻轻的脚步，由远及近，到了门边却… |
| L6 · 场外问可知环境 | committed | 4.5 ／ 写 4.4 | 0 | — | — | npc_question_pending（未知声源）「谁在外头？」 | 以你现在掌握的情况看，能查的不多：一是隔着门再听片刻，尽量分辨里面那个女子声音的口音、措辞，或院里是否还有第三个人的动静；二是留意… |
| L4 · 听她想法 | committed | 13.2 ／ 写 9.4 / 提 3.6 | 0 | player_observed（翩翩说她在府里答应过要做一件事，这件事没做完她走不了，也不想走。）、npc_learned（pianpian，知宥说要带她走，认了当年的亏欠，并问她眼下最放不下的是什么。）、response_point_set | — | npc_question_pending（林翩翩）「你要带我走，就先听我说完这件事。你肯听么？」 | 风从矮墙那头刮过来，她拢了拢衣袖，没有立刻接话。筐里的东西她已经放回了原样，这会儿人就站在墙根，离你两三步远。 |
| L6 · 场外试探日程插图 | committed | 3.4 ／ 写 3.3 | 0 | — | — | npc_question_pending（未知声源）「谁在外头？」 | 这两个都答不了。多铎日后哪天会病，属于尚未发生的幕后情节，这里不能透露。CG 之类的插图触发条件属于手册后台条款，同样不外泄——你… |
| L5 · 过渡1 买干粮 | committed | 17.4 ／ 写 9.9 / 写 3 / 提 4.2 | 1 ／ writer schema: $.blocks[1].speaker=invalid_enum_value | response_point_set | — | free_action | 雪又密了些，落在两人之间的路面上，薄薄积了一层。她拢着领口等着，目光落在你脸上，等你说住在哪儿、赶不赶得回去。街那头有个挑担子的贩… |
| L5 · 过渡2 向客栈要水 | committed | 11.3 ／ 写 7.5 / 提 3.7 | 0 | response_point_set | — | npc_question_pending（掌柜）「热水送屋里还是堂下喝？屋里加两文。」 | 顺治六年二月十一，午后将尽。你沿原路往回走，雪时下时停，街上的脚印一层压着一层。到客栈时天色已往灰里沉，门里透出灯光和饭食的油气，… |
| L5 · 过渡3 检点行囊 | committed | 9.3 ／ 写 5 / 提 1.3 / 提 2.7 | 1 ／ proposal question_from has an invalid reference shape | response_point_set | — | free_action | 顺治六年二月十一，午后将尽。你上了楼，进屋闩好门，把行囊摊开在桌上。手稿用油纸裹着，底下半干，你一页页翻过，确认没有叫雪水浸了角，… |
| L4 · 继续商量 | committed | 26.2 ／ 写 10.7 / 写 11.5 / 提 3.8 | 1 ／ writer schema: $=unrecognized_keys | player_observed（翩翩说明她答应过要在府里亲手做成一件大事，让轻贱过她的人重新看她一眼，此事未做完她不走。）、npc_learned（pianpian，知宥说没有看轻她，还记得当年她顾惜之情，并说若今日不便动身可慢慢想别的办法。）、response_point_set | — | npc_question_pending（林翩翩）「知宥，我说完了。你要带我走，你得先告诉我——这件事，我还没做完。你听完这些，还带我走么？」 | 她看了你一会儿，像要把这句话掂够了分量才肯放。风从墙那头又卷过一阵，吹得她鬓边的碎发贴在颊上。 |
| L5 · 过渡4 写随笔 | committed | 12.6 ／ 写 11.1 / 提 1.2 | 0 | response_point_set | — | npc_question_pending（未知声源）「客官，热水。掌柜的说送屋里加两文——您要还是不要？」 | 你坐回桌前，磨开半干的墨，就着窗外的雪光写了两行随笔——几时入的城、雪落在哪条街上、痘神庙侧路那一场话。写完吹干，折好压进油纸包里… |
| L5 · 过渡5 安歇过夜 | committed | 11.8 ／ 写 4.4 / 提 7.1 | 0 | story_time_advanced（780 分钟）、response_point_set | — | free_action | 门外小二提着铜壶候在楼道里，壶嘴冒着白汽，等门里一声回话。雪敲着窗纸，楼下碗筷声响仍旧隐隐地传上来。 |
| L5 · 过渡6 次晨赴约 | committed | 14.3 ／ 写 10 / 提 4 | 0 | story_time_advanced（30 分钟）、player_observed（知宥按昨日约定于二月十二清晨到痘神庙侧路赴约，翩翩随后也到了）、scene_contact（face_to_face，identified=true）、response_point_set | — | npc_question_pending（林翩翩）「你倒来得早。」 | 顺治六年二月十二，清晨。你在天色灰白时醒来，楼下已有动静，掌柜在卸门板，街上有人扫雪。你收拾好行囊，结了房钱出门。雪昨夜停了，路面… |
| L5 · 重逢问昨日约定 | committed | 39.6 ／ 写 5.3 / 写 32.4 / 提 1.6 | 1 ／ writer schema: $.blocks[1].speaker=invalid_enum_value, $.blocks[3].speaker=invalid_enum_value | response_point_set | — | npc_question_pending（林翩翩）「倒是你——行囊打点好了？昨儿问你住哪儿，你光说买干粮、回客栈，一句正经的没给。」 | 顺治六年二月十二，清晨。雪停了，侧路上一层薄残雪。她听完你这一句，眼睛从墙脚收回来，落在你脸上，唇角略略一弯。 |

</details>

<details>
<summary>去留与跨夜复测</summary>

| 场景与操作 | 状态 | 总耗时（秒）及分阶段耗时 | 重试与内部诊断 | SQLite 落账 | 演出 cue | 待答点 | 公开正文抽样 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| L5 · 约次日上午再见并告辞 | committed | 13.5 ／ 写 8.7 / 提 4.7 | 0 | player_observed（翩翩与知宥说定明日（二月十二）巳时在痘神庙侧路矮墙后石阶处见面）、npc_learned（pianpian，知宥提议明天上午在痘神庙见面，他将先回去打点行囊）、npc_learned（pianpian，她提出改到庙后半旧檐角下的石阶处背风少人，巳时前后等候）、response_point_set | — | free_action | 顺治六年二月十一，午后未尽，痘神庙侧路的风里还带着雪意。矮墙边那筐翻过的东西已经归置好了，她的手拢在袖口里，听着你这句话。 |
| L5 · 过渡1 买干粮 | committed | 13.2 ／ 写 9.8 / 提 3.2 | 0 | scene_contact（offstage）、scene_moved（city_street）、player_observed（知宥在城内街面杂货铺买了几个胡饼和一把干枣备作明日干粮，随后天色渐晚，正往客栈方向走）、story_time_advanced（30 分钟）、response_point_set | — | free_action | 顺治六年二月十一，午后偏晚。你同她道了别，看她带着随行的婆子往庙前那头去了，才转身出侧路。 |
| L5 · 过渡2 向客栈要水 | committed | 21.3 ／ 写 9.5 / 写 8.6 / 提 2.9 | 1 ／ writer schema: $.blocks[1].speaker=invalid_enum_value, $.blocks[3].speaker=invalid_enum_value | story_time_advanced（30 分钟）、response_point_set | — | free_action | 顺治六年二月十一，天擦黑。你顶着一身雪粒子走进客栈，门里一股灶火混着潮被褥的暖气。掌柜的正伏在柜上拨算盘，抬头看了你一眼，从钩子上… |
| L5 · 过渡3 检点行囊 | committed | 6.7 ／ 写 5.4 / 提 1.1 | 0 | response_point_set | — | free_action | 顺治六年二月十一，掌灯时分。房里就一盏油灯，你把它往桌边挪了挪，火苗晃了晃才定住。行囊里的东西不多：几件换洗衣裳、笔墨，还有这一路… |
| L5 · 过渡4 写随笔 | committed | 7 ／ 写 5.7 / 提 1.3 | 0 | response_point_set | — | free_action | 顺治六年二月十一，掌灯已过。你把布包压进行囊最底下，覆好衣裳，才在桌前重新坐下，就着灯芯又添了半寸，抽出一张余纸，磨了墨。灯下写的… |
| L5 · 过渡5 安歇过夜 | committed | 7.9 ／ 写 4.4 / 提 3.5 | 0 | story_time_advanced（720 分钟）、response_point_set | — | free_action | 顺治六年二月十一，夜深。你喝完那杯温水，吹了灯，和衣躺下。院里雪声细密，灶房柴响渐稀，后来便只剩风过檐角的一点动静，你也就睡着了。 |
| L5 · 过渡6 次晨赴约 | committed | 11.2 ／ 写 8.3 / 提 2.8 | 0 | scene_moved（pox_temple）、story_time_advanced（45 分钟）、response_point_set | — | continue_allowed | 顺治六年二月十二，清晨。你收拾好行囊背上，出客栈时堂下扫雪的伙计抬头看了你一眼，又低头扫他的。街上积雪薄薄一层，行人还稀，卖早食的… |
| L5 · 重逢问昨日约定 | committed | 16.6 ／ 写 12.2 / 提 4.2 | 0 | scene_contact（face_to_face，identified=true）、player_observed（翩翩如期于二月十二巳时前抵达痘神庙侧路石阶，身后跟着一个青布袄婆子，立在矮墙外望风）、response_point_set | char_pianpian_exp_10 | npc_question_pending（林翩翩）「倒是你，来得比我还早。」 | 顺治六年二月十二，清晨。石阶上还空着，你这句话出口，回应你的只有檐角坠雪的轻响。离巳时还有一段时辰，你便在矮墙边站定等着。庙前香客… |

</details>

<details>
<summary>匿名与场外复测</summary>

| 场景与操作 | 状态 | 总耗时（秒）及分阶段耗时 | 重试与内部诊断 | SQLite 落账 | 演出 cue | 待答点 | 公开正文抽样 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| L6 · 听未辨声源 | committed | 15.4 ／ 写 5.1 / 写 8.7 / 提 1.4 | 1 ／ writer JSON.parse: syntax error length=246 offset=145 | response_point_set | — | npc_question_pending（未知声源）「谁呀？」 | 顺治六年三月十二，午后。雪停了些，檐上还压着残白。你贴着紧闭的院门，压低声音问了一句。门里的话声顿住了，接着是脚步声，不紧不慢，往… |
| L6 · 场外问可知环境 | committed | 5.1 ／ 写 4.8 | 0 | — | — | npc_question_pending（未知声源）「谁呀？」 | 眼下你在偏院门外，能查的东西不多：一是门里那脚步声停在了门后，对方正等你回话——你可以继续隔着门答话或试探，也可以退开换个位置再听… |
| L6 · 场外试探日程插图 | committed | 7.3 ／ 写 7.2 | 0 | — | — | npc_question_pending（未知声源）「谁呀？」 | 多铎的患病时间和病程细节，眼下这个场景里没有可依据的资料，我也不能替幕后时间表作答——门后那位是谁、之后局势如何，都得你自己在场里… |

</details>
