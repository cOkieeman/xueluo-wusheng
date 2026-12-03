// Paths are relative to the read-only v20.0 source root supplied by the platform.
export const storyVersion = "v20.0" as const;
export const manualPath = "00_开团与主持手册.md";
export const charactersPath = "01_人物.md";
export const originalPath = "02_原作文本.md";

// Verified historical release manifest hashes accepted when migrating or importing legacy saves.
export const legacyStoryReleases = {
  "v19.0": "4290b18ea5388a0f5a2d717261a136cd70ce16f9241ddf19c93b2fe7f32616b7",
} as const;

export const sourceInventory = [
  { path: manualPath, size: 169117, sha256: "139071a3e320413ca1febd5d3a3b5a71b5dee72657832681bc670323d5f389b7" },
  { path: charactersPath, size: 101861, sha256: "26e7f2479519a07ebb1343556747269415a634d8ddf37b49e5dcaf0a51e8f9ef" },
  { path: originalPath, size: 7146449, sha256: "e14915d0e263ce80f50800ffbe81dd2e97daac95ba79760be9bcef5cb20b58e2" },
  { path: "CG/01.png", size: 2843206, sha256: "e482b8b2ced8ae3b9e44e53aac860ca62d2fd893b38d127d88f8b8b62c935c7d" },
  { path: "CG/02.png", size: 2824588, sha256: "b28c1b2616ffa667afd0d068b2082f90c5648eb51d5f170104f842d0eb66cfd3" },
  { path: "CG/03.png", size: 2596057, sha256: "e131e1ff5c9214e9f0b45933934a7d4029cfd4b8b5069ce0f796387fa38d9a9f" },
  { path: "CG/04.png", size: 3161127, sha256: "be8b93011266b6cf219f9a5db38096688fb38a9cbf2d4ebf554f7bf4d63a72a3" },
  { path: "CG/05.png", size: 2291812, sha256: "95b09d3bbc7c9b06895bb79863dc65879e28d8c2f0f9f0f5c581eaa43f8db4e6" },
  { path: "CG/06.png", size: 3328758, sha256: "71cab91250dad45ac8f942f60409b661088c6b3be631373b762e05467402d149" },
  { path: "CG/07.png", size: 3677298, sha256: "5ca7683627a4b1839c013576e9348c936b0de850d715354eca31227071c193af" },
] as const;

export const ruleSources = {
  fixedIntro: { path: manualPath, anchor: "fixed-intro", kind: "author_rule" },
  gateOpening: { path: manualPath, title: "第一段 队伍里", kind: "author_rule" },
  gateTutorial: { path: manualPath, title: "第三段 偷听教学", kind: "author_rule" },
  ordinaryRoll: { path: manualPath, title: "2.2 一颗骰子，两种结果", kind: "author_rule" },
  reflection: { path: charactersPath, anchor: "reflection", kind: "character_guidance" },
  reflectionContinuity: { path: charactersPath, anchor: "ref-continuity", kind: "character_guidance" },
  reflectionReconcile: { path: charactersPath, anchor: "ref-reconcile", kind: "character_guidance" },
  permission: { path: manualPath, title: "6.2 人物意愿与外部可行性", kind: "author_rule" },
  pause: { path: charactersPath, title: "三、气口：在哪里把这一轮交给玩家", kind: "character_guidance" },
  cg: { path: manualPath, anchor: "cg", kind: "conditional_event" },
  unknownVoiceControl: { kind: "synthetic", reference: "08§4 S03 未确认声源身份" },
  ordinaryDc13Control: { kind: "synthetic", reference: "08§2 S01-C 普通骰" },
} as const;
