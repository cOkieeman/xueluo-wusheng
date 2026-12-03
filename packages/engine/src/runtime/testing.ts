import { WorldStateSchema } from "@xueluo/contracts/internal";
import type { WorldState } from "@xueluo/contracts/internal";
import type { InternalRuntimeOptions } from "./index.js";
import { makeRuntime } from "./index.js";

/** Deterministic checkpoint injection for Node tests. Kept outside the package entry point. */
export const createFixtureRuntime = (options: InternalRuntimeOptions, initialState: WorldState) =>
  makeRuntime(options, WorldStateSchema.parse(initialState));
