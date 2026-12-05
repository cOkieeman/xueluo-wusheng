import type { StoryContext } from "@xueluo/contracts/internal";
import { getStoryMoment, mayMeetPianpian } from "../domain/calendar.js";
import { charactersPath, manualPath } from "./index.js";

type Chapter = (path: typeof manualPath | typeof charactersPath, heading: string, max?: number) => Promise<void>;

export const npcGuidance = [
  "一、先让这个人判断和行动",
  "二、让台词成为交谈",
  "三、气口：在哪里把这一轮交给玩家",
  "四、动作与旁白：让人在场，让意思有着落",
  "六、生成后只检查这些要紧处",
] as const;

export function involvesPianpian(state: StoryContext["state"], text: string) {
  if (state.visibility !== "offstage" || state.location === "courtyard" ||
      state.location === "courtyard_outer_wall" || mayMeetPianpian(state) ||
      state.ending?.phase === "reconciliation") return true;
  const { month, day } = getStoryMoment(state).date;
  return month === 2 && day >= 11 && day <= 15 &&
    /翩翩|林姑娘|上香|烧香|进庙|拜神|痘神庙/u.test(text);
}

export function discussingDeparture(state: StoryContext["state"], text: string, history: StoryContext["history"] = []) {
  const recentActions = history.filter(block => block.kind === "player_action").slice(-2);
  return state.relationships === "offered" || state.relationships === "considering" ||
    /活下去|舍不得死|想活|跟我走|带你走|带她走|同行|出城|离开|劝留|为什么非|非得是你|刺杀|打算|计划|收手|停手|报仇|将来|以后|心事|病讯|敬重|看重|看轻|配得上|大事|自尊/u.test(text) ||
    recentActions.some(block => /带你走|带她走|跟我走|一起离开|一起出城/u.test(block.text));
}

export function afterOriginalAction(state: StoryContext["state"]) {
  const { month, day } = getStoryMoment(state).date;
  const milestones = state.calendar?.milestones;
  if (milestones?.pianpian_original_action_completed) return true;
  if (milestones?.pianpian_plan_paused && !milestones.pianpian_plan_resumed) return false;
  return Boolean(milestones?.doduo_onset || state.ending?.health === "ill_at_risk" ||
    month > 2 || (month === 2 && day > 15));
}

export async function loadStandingGuidance(chapter: Chapter) {
  await chapter(manualPath, "1.1 玩家授权与NPC行动", 2400);
  await chapter(manualPath, "1.2 事实与知识", 1200);
  await chapter(manualPath, "1.6 每个人都在过自己的日子（**而他们会防着你**）");
  for (const heading of npcGuidance) await chapter(charactersPath, heading);
  await chapter(manualPath, "2.3 难度怎么定，什么时候才掷");
}

export async function loadStoryGuidance(ctx: StoryContext, text: string, chapter: Chapter, turnChapter: Chapter) {
  const { state, decision } = ctx;
  if (decision || /判定|掷骰|骰点|难度/u.test(text)) await turnChapter(manualPath, "2.2 一颗骰子，两种结果", 2400);
  if (state.location === "yongding_gate") {
    await chapter(manualPath, "3.3 城中的规则与生活");
    await chapter(manualPath, "4.1 方知宥");
    await chapter(manualPath, "第二段 前面两人说话");
    await chapter(manualPath, "第三段 偷听教学");
  } else if (/来京|北京的路|同行|这四年|从前怎么|我怎么来/u.test(text)) {
    await turnChapter(manualPath, "4.1 方知宥");
  } else if (/红点|疹|发烧|发热|病相|病情/u.test(text)) {
    await turnChapter(manualPath, "4.1f 知宥的病相和行动");
  }

  if (involvesPianpian(state, text)) {
    await chapter(manualPath, "4.2 林翩翩");
    await chapter(charactersPath, "一 1649年的起点");
    await chapter(charactersPath, "二 判断这句话触到哪里");
    await chapter(charactersPath, "三 从她眼下的心情接话");
    await chapter(charactersPath, "ref-continuity");
    await chapter(charactersPath, "五、林翩翩：把实时变化写成眼前的人");
    await chapter(manualPath, "6.2 人物意愿与外部可行性", 1000);
    await chapter(manualPath, "6.3 关键交谈怎样继续", 1200);
    if (/记得|想起|煎药|送粥|记起来/u.test(text)) await turnChapter(charactersPath, "ref-r1", 1500);
    if (/喜欢你|爱你|心悦|心仪/u.test(text)) await turnChapter(charactersPath, "ref-r2", 4400);
    if (discussingDeparture(state, text, ctx.history) || /复仇|轻贱|值得|后悔|花魁/u.test(text)) {
      await chapter(charactersPath, "ref-r4", 1600);
      const cal = state.calendar;
      if (!afterOriginalAction(state)) {
        await chapter(charactersPath, "ref-r3");
        await chapter(charactersPath, "ref-r41");
      } else if (cal?.milestones.courtyard_rules_enforced || cal?.milestones.courtyard_guard_tightened || cal?.milestones.pianpian_questioned) {
        await chapter(charactersPath, "ref-r44");
      } else if (state.ending?.duoduo_news_known || cal?.milestones.doduo_onset) {
        await chapter(charactersPath, "ref-r43");
      } else {
        await chapter(charactersPath, "ref-r42");
      }
      await chapter(charactersPath, "ref-r6");
    }
    if (["agreed", "permitted", "completed"].includes(state.relationships) ||
        state.ending?.left_estate || state.ending?.phase === "reconciliation") {
      await chapter(charactersPath, "ref-vitality", 600);
    }
    if (state.ending?.phase === "reconciliation") await chapter(charactersPath, "ref-reconcile");
  }
  if (state.location === "huode_temple" || /老林头|火德观/u.test(text)) {
    await chapter(charactersPath, "lin", 5000);
  }
}
