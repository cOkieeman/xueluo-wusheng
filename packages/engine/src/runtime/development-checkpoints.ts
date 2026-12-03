import type { GameRuntimePort, PlayerSnapshot } from "@xueluo/contracts";
import type { WorldState } from "@xueluo/contracts/internal";
import { openingState } from "../domain/reducer.js";
import { failure, GameRuntimeError } from "./projection.js";

export type DevelopmentCheckpointId = "S02" | "S03" | "S03_known_voice";

export interface DevelopmentGameRuntime extends GameRuntimePort {
  createCheckpointCampaign(id: DevelopmentCheckpointId): Promise<PlayerSnapshot>;
}

/** Synthetic prehistory for integration and author review. Each opening describes only
 * what the player already knows at this point, before the first generated reply. */
export function developmentCheckpoint(id: DevelopmentCheckpointId) {
  if (id !== "S02" && id !== "S03" && id !== "S03_known_voice") {
    throw new GameRuntimeError(failure("INVALID_INPUT"));
  }
  const atDoor = id === "S02";
  const heardKnownVoice = id === "S03_known_voice";
  const opening = atDoor
    ? "你按回帖约定到偏院门边归还旧物。门开着，林翩翩站在门内，你看得清她的脸。"
    : heardKnownVoice
      ? "你站在偏院门外。隔着关紧的门，你听见说话声，认出是林翩翩的声音。"
      : "你站在偏院门外。隔着关紧的门，你听见里面有人说话，还分辨不出是谁。";
  const state: WorldState = {
    ...openingState(),
    scene: { lunar_date: "顺治六年三月十二", time_of_day: "午后", location_label: atDoor ? "偏院门边" : "偏院门外" },
    location: atDoor ? "courtyard" : "courtyard_outer_wall",
    visibility: atDoor ? "face_to_face" : heardKnownVoice ? "behind_wall" : "unknown_voice",
    identity_known: atDoor || heardKnownVoice,
    intro_pending: false, gate_queue: false, inventory: [], cg06_doorway: atDoor,
    facts: [opening],
  };
  const title = atDoor ? "开发检查点 · 偏院当面" : heardKnownVoice ? "开发检查点 · 隔门辨声" : "开发检查点 · 隔门听声";
  return { state, title, opening };
}
