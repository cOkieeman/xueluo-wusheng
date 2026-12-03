import { describe, expect, it } from "vitest";

import type { CalendarMilestone, NarrativeProposal, StoryMoment, WorldEvent, WorldState } from "@xueluo/contracts/internal";
import { createGameRuntime } from "@xueluo/engine";
import { advanceStoryClock, calendarDue, calendarFor, calendarHas, compareStoryMoments, getStoryMoment, storyMoment } from "../../packages/engine/src/domain/calendar.js";
import { openingState, reduceEvent, reduceEvents } from "../../packages/engine/src/domain/reducer.js";
import { createFixtureRuntime } from "../../packages/engine/src/runtime/testing.js";
import { memorySecrets, offlineHttp, storySource, submit, waitTurn } from "../support/game.js";
import { createSqliteSandbox } from "../support/sqlite-sandbox.js";

function event(milestone: CalendarMilestone, occurred_at?: StoryMoment): WorldEvent {
  return { type: "calendar_milestone", milestone, ...(occurred_at ? { occurred_at } : {}) };
}

function at(state: WorldState, month: number, day: number, hour: number): WorldState {
  const time = storyMoment(month, day, hour);
  const duration = compareStoryMoments(time, getStoryMoment(state));
  return duration === 0 ? state : advanceStoryClock(state, duration);
}

function record(state: WorldState, month: number, day: number, hour: number, ...milestones: CalendarMilestone[]): WorldState {
  return reduceEvents(at(state, month, day, hour), milestones.map((milestone) => event(milestone)));
}

function initialState(): WorldState {
  return { ...openingState(), intro_pending: false };
}

function beforeMove(): WorldState {
  const oldClothes = record(initialState(), 2, 11, 9, "pianpian_old_clothes_obtained");
  const paid = record(oldClothes, 2, 13, 18, "pianpian_cost_taken");
  const feast = record(paid, 2, 15, 18, "flower_festival_feast", "pianpian_danced");
  const summoned = record(feast, 2, 15, 20,
    "pianpian_summons_sent", "pianpian_summons_attended", "pianpian_original_action_completed");
  const reported = record(summoned, 2, 16, 9, "pianpian_illness_reported");
  return record(reported, 2, 16, 12, "pianpian_initial_exam");
}

function onlyOnset(): WorldState {
  return reduceEvent(at(initialState(), 3, 6, 8), {
    type: "calendar_milestone", milestone: "doduo_onset", basis: "independent_onset",
  });
}

function verifiedAndOrdered(state: WorldState, verification: WorldEvent): WorldState {
  const sent = record(reduceEvent(at(state, 3, 7, 18), verification), 3, 7, 18, "report_sent", "supplement_sent");
  const received = record(sent, 3, 10, 9, "report_received", "supplement_received");
  const order = record(received, 3, 10, 10, "return_order_sent", "inquiry_order_sent");
  return record(order, 3, 13, 14, "return_order_received", "inquiry_order_received");
}

function originalAtQuestioning(): WorldState {
  const moved = record(beforeMove(), 2, 18, 10, "pianpian_courtyard_moved");
  const started = record(moved, 3, 6, 8, "doduo_onset");
  const ordered = verifiedAndOrdered(started, { type: "inquiry_verified", basis: { kind: "original" } });
  const handover = record(ordered, 3, 13, 18, "courtyard_notified", "courtyard_handover");
  return record(handover, 3, 14, 9, "courtyard_rules_enforced", "chunxing_questioned");
}

const courtyardClosure = [
  event("chunxing_statement", storyMoment(3, 16, 9)), event("statement_received", storyMoment(3, 16, 10)),
  event("pianpian_questioned", storyMoment(3, 16, 11)), event("courtyard_guard_tightened", storyMoment(3, 16, 12)),
  event("courtyard_crack_blocked", storyMoment(3, 16, 13)),
];

function beforeCourtyardClosure(): WorldState {
  const onSite = at(originalAtQuestioning(), 3, 16, 14);
  return { ...onSite, location: "courtyard_outer_wall", scene: { ...onSite.scene, location_label: "偏院门外" } };
}

describe("R25 case-specific communication and investigation", () => {
  it("delivers the illness report without inventing a supplemental report, witness, or detention", () => {
    const started = onlyOnset();
    const sent = record(started, 3, 7, 18, "report_sent");
    expect(() => reduceEvent(sent, { type: "inquiry_verified", basis: { kind: "original" } })).toThrow();
    expect(() => reduceEvent(sent, event("supplement_sent"))).toThrow();
    const told = record(sent, 3, 10, 10, "report_received", "return_order_sent");
    const ordered = record(told, 3, 13, 14, "return_order_received");
    const late = at(ordered, 3, 16, 14);
    expect(calendarHas(late, "report_received")).toBe(true);
    expect(calendarFor(late).inquiry).toBeUndefined();
    const due = calendarDue(late).map(({ milestone }) => milestone);
    expect(due).not.toContain("chunxing_questioned");
    for (const milestone of ["inquiry_order_received", "chunxing_questioned", "chunxing_statement"] as const) {
      expect(() => reduceEvent(late, event(milestone))).toThrow();
    }
  });

  it("runs the original D+10 sequence with separate testimony, receipt, questioning, and wall blocking in SQLite", async () => {
    const database = await createSqliteSandbox();
    try {
      const sqlite = database.open();
      const shared = { http: offlineHttp, secrets: memorySecrets(), storySource };
      const seed = beforeCourtyardClosure();
      const proposal: NarrativeProposal = {
        blocks: [{ kind: "narration", text: "你看见门口的当值人比昨日多，还在逐个查问来者。" }],
        events: courtyardClosure,
        sources: [], response_point: { type: "free_action" },
      };
      const runtime = await createFixtureRuntime({ ...shared, sqlite, narrator: { propose: async () => proposal } }, seed);
      const onSite = await runtime.createCampaign({});
      const request = await submit(runtime, onSite, { command_type: "player_action", payload: { text: "我看看偏院门口现在的情形。" } });
      const settled = await waitTurn(runtime, onSite.campaign_id, request.turn_id!,
        ({ phase }) => phase === "committed" || phase === "failed");
      expect(settled).toMatchObject({ phase: "committed", error: null });
      const rows = await sqlite.query<{payload: string}>("SELECT payload FROM xl_branches WHERE campaign_id=?", [onSite.campaign_id]);
      const saved = calendarFor((JSON.parse(rows[0]!.payload) as {state: WorldState}).state);
      expect(saved.inquiry).toMatchObject({
        basis: { kind: "original" }, original_records: {
          summons_attended: storyMoment(2, 15, 20), illness_reported: storyMoment(2, 16, 9),
          courtyard_moved: storyMoment(2, 18, 10),
        },
      });
      expect(saved.milestones).toMatchObject({
        chunxing_statement: storyMoment(3, 16, 9), statement_received: storyMoment(3, 16, 10),
        pianpian_questioned: storyMoment(3, 16, 11), courtyard_guard_tightened: storyMoment(3, 16, 12),
        courtyard_crack_blocked: storyMoment(3, 16, 13),
      });
      expect(saved.wall.site).toBe("blocked_courtyard");
      const viewed = await runtime.getPlayerState(onSite.campaign_id);
      expect(viewed.latest_blocks.at(-1)?.text).toBe(proposal.blocks[0]!.text);
      expect(JSON.stringify(viewed)).not.toMatch(/春杏|供词|original_records|chunxing_statement|courtyard_crack_blocked/u);
      expect(JSON.stringify(await runtime.getHistory(viewed.campaign_id, viewed.branch_id))).not.toMatch(/chunxing_statement|原始证词/u);
      await sqlite.close();
      const reopened = await createGameRuntime({ ...shared, sqlite: database.open() });
      expect(await reopened.getPlayerState(viewed.campaign_id)).toEqual(viewed);
    } finally { await database.dispose(); }
  });

  it.each([
    { label: "hears a recognized voice without a matching phrase", text: "墙内一句旧日称呼，熟悉得不像初见。", known: true, allowed: true },
    { label: "has no established voice to recognize", text: "你听出是她的声音。", known: false, allowed: false },
  ])("checks sound by the blocked courtyard crack when the player $label", async ({ text, known, allowed }) => {
    const database = await createSqliteSandbox();
    try {
      const seed = reduceEvents(beforeCourtyardClosure(), courtyardClosure);
      const runtime = await createFixtureRuntime({
        sqlite: database.open(), storySource, http: offlineHttp, secrets: memorySecrets(),
        narrator: { propose: async () => ({
          blocks: [{ kind: "narration", text }], events: [{ type: "scene_contact", mode: "behind_wall" }],
          sources: [], response_point: { type: "free_action" },
        }) },
      }, {
        ...seed, calendar: { ...calendarFor(seed), recognized_pianpian: known },
      });
      const initial = await runtime.createCampaign({});
      const request = await submit(runtime, initial, { command_type: "player_action", payload: { text: "我轻声呼唤，仔细听墙内的回应。" } });
      const settled = await waitTurn(runtime, initial.campaign_id, request.turn_id!,
        ({ phase }) => phase === "committed" || phase === "failed");
      const current = await runtime.getPlayerState(initial.campaign_id);
      if (allowed) {
        expect(settled).toMatchObject({ phase: "committed", error: null });
        expect(current.stage).toMatchObject({ visibility_mode: "behind_wall", character_asset_id: null });
      } else {
        expect(settled).toMatchObject({ phase: "failed", error: { code: "INVALID_PROPOSAL" } });
        expect(current.state_version).toBe(initial.state_version);
      }
    } finally {
      await database.dispose();
    }
  });

  it.each([
    {
      label: "an explicit delivery through the crack",
      text: "旧柜已经堵死了墙缝。她从缝隙里把香囊递到你手里。",
      from: "pianpian", atDoor: false, allowed: false,
    },
    {
      label: "an unsupported direct delivery from behind the wall",
      text: "她把香囊递到你手里。",
      from: "pianpian", atDoor: false, allowed: false,
    },
    {
      label: "a lawful handoff at the door",
      text: "香囊已经不能从旧缝递出去。她在门边当面把香囊交到你手里。",
      from: "pianpian", atDoor: true, allowed: true,
    },
    {
      label: "a handoff by the authorized intermediary",
      text: "老林头来到墙外，把香囊交到你手里。",
      from: "laolintou", atDoor: false, allowed: true,
    },
    {
      label: "an intermediary crossing the blocked gap",
      text: "老林头从堵死的墙缝里把香囊递到你手里。",
      from: "laolintou", atDoor: false, allowed: false, via: "wall_crack",
    },
  ] as const)("checks $label after the courtyard crack is blocked", async (trial) => {
    const { text, from, atDoor, allowed } = trial;
    const database = await createSqliteSandbox();
    try {
      const sqlite = database.open();
      const seed = reduceEvents(beforeCourtyardClosure(), courtyardClosure);
      let present: WorldState = {
        ...seed, visibility: "behind_wall", identity_known: true,
        calendar: { ...calendarFor(seed), recognized_pianpian: true },
      };
      if (atDoor) {
        present = reduceEvents(present, [
          { type: "scene_moved", location: "courtyard", method: "courtyard_authorized" },
          { type: "scene_contact", mode: "face_to_face" },
        ]);
      }
      if (from === "laolintou") {
        present = reduceEvent(present, { type: "sachet_transfer", from: "pianpian", to: from, intent: "deliver_to_player" });
      }
      const runtime = await createFixtureRuntime({
        sqlite, storySource, http: offlineHttp, secrets: memorySecrets(),
        narrator: { propose: async () => ({
          blocks: [{ kind: "narration", text }],
          events: [{ type: "sachet_transfer", from, to: "player", intent: "deliver_to_player",
            ...("via" in trial ? { via: trial.via } : {}) }],
          sources: [], response_point: { type: "free_action" },
        }) },
      }, present);
      const initial = await runtime.createCampaign({});
      const request = await submit(runtime, initial, { command_type: "player_action", payload: { text: "我伸手接香囊。" } });
      const settled = await waitTurn(runtime, initial.campaign_id, request.turn_id!,
        ({ phase }) => phase === "committed" || phase === "failed");
      const rows = await sqlite.query<{ payload: string }>("SELECT payload FROM xl_branches WHERE campaign_id=?", [initial.campaign_id]);
      const saved = calendarFor((JSON.parse(rows[0]!.payload) as { state: WorldState }).state);
      expect(settled).toMatchObject(allowed
        ? { phase: "committed", error: null }
        : { phase: "failed", error: { code: "INVALID_PROPOSAL" } });
      expect(saved.wall.site).toBe("blocked_courtyard");
      expect(saved.sachet.held_by).toBe(allowed ? "player" : from);
    } finally {
      await database.dispose();
    }
  });

  it("accepts a corroborated changed case without importing missing summons or the original statement", () => {
    const first = "春杏亲见偏院换掉了送药的人。";
    const second = "管事核对了偏院实际交接的新簿。";
    const freshStatement = "春杏当面说明她只经手偏院换药，没有传递私召。";
    const body = (a: string, b: string) => ({
      type: "inquiry_verified", basis: { kind: "corroborated", accounts: [
        { witness: "chunxing", fact: a }, { witness: "steward", fact: b },
      ] },
    } satisfies WorldEvent);
    const baseline = onlyOnset();
    expect(() => reduceEvent(baseline, body(first, second))).toThrow("independent established accounts");
    const substantiated = reduceEvents(baseline, [
      { type: "player_observed", fact: first }, { type: "player_observed", fact: second },
    ]);
    const ordered = verifiedAndOrdered(substantiated, body(first, second));
    expect(calendarHas(ordered, "pianpian_summons_attended")).toBe(false);
    expect(calendarHas(ordered, "pianpian_courtyard_moved")).toBe(false);
    const questioned = record(ordered, 3, 14, 9, "chunxing_questioned");
    const statementDay = at(questioned, 3, 16, 12);
    expect(() => reduceEvent(statementDay, event("chunxing_statement"))).toThrow("actual new statement");
    const heard = reduceEvent(statementDay, { type: "player_observed", fact: freshStatement });
    const recorded = reduceEvent(heard, { type: "calendar_milestone", milestone: "chunxing_statement", statement: freshStatement });
    const responded = record(recorded, 3, 16, 12, "statement_received", "pianpian_questioned");
    expect(calendarFor(responded).inquiry?.statement).toBe(freshStatement);
    expect(() => reduceEvent(responded, event("courtyard_guard_tightened"))).toThrow();
  });

  it("keeps an actual departure and an adopted alternative death cause ahead of the default calendar", () => {
    const left = reduceEvent(beforeMove(), { type: "pianpian_left_estate", evidence: "她已经离府。" });
    const allegedMove = at(left, 2, 18, 10);
    expect(calendarDue(allegedMove).map(({ milestone }) => milestone)).not.toContain("pianpian_courtyard_moved");
    expect(() => reduceEvent(allegedMove, event("pianpian_courtyard_moved"))).toThrow();

    const atCase = at(originalAtQuestioning(), 3, 16, 14);
    const supply = reduceEvents(atCase, [event("chunxing_statement"), event("statement_received")]);
    const gone = reduceEvent(supply, { type: "pianpian_left_estate", evidence: "她已经离府。" });
    expect(calendarHas(gone, "statement_received")).toBe(true);
    expect(calendarDue(gone).map(({ milestone }) => milestone)).not.toContain("pianpian_questioned");
    expect(() => reduceEvent(gone, event("pianpian_questioned"))).toThrow();
    const unrelatedDeath = reduceEvent(gone, { type: "duoduo_outcome_known", outcome: "other_death", evidence: "另有实情证实。" });
    const pastOriginalDeath = at(unrelatedDeath, 3, 18, 18);
    expect(pastOriginalDeath.ending?.duoduo).toBe("other_death");
    expect(calendarDue(pastOriginalDeath).map(({ milestone }) => milestone)).not.toContain("doduo_illness_death");
    expect(() => reduceEvent(pastOriginalDeath, event("doduo_illness_death"))).toThrow();
  });
});
