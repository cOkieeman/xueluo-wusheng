import type { GameRuntimePort } from '../contracts/public';
import { LocalEngineBridgeRuntime, probeLocalEngineHost } from './localEngineAdapter';
import { FixtureReplayRuntime } from './mockAdapter';

export type EngineBackendKind = 'real_local_engine' | 'demo_fixture';

const ENGINE_PREF_KEY = 'xueluo_engine_backend_v1';

const realLocalRuntime = new LocalEngineBridgeRuntime();
const fixtureRuntime = new FixtureReplayRuntime();

let activeKind: EngineBackendKind = 'real_local_engine';

export function getSavedEnginePreference(): EngineBackendKind {
  try {
    const raw = localStorage.getItem(ENGINE_PREF_KEY);
    if (raw === 'demo_fixture' || raw === 'real_local_engine') return raw;
  } catch {
    // ignore
  }
  return 'real_local_engine';
}

export function setActiveEngineKind(kind: EngineBackendKind, persist = true): GameRuntimePort {
  activeKind = kind;
  if (persist) {
    try {
      localStorage.setItem(ENGINE_PREF_KEY, kind);
    } catch {
      // ignore
    }
  }
  return getRuntimeAdapter();
}

export function getActiveEngineKind(): EngineBackendKind {
  return activeKind;
}

export function getRuntimeAdapter(kind: EngineBackendKind = activeKind): GameRuntimePort {
  return kind === 'real_local_engine' ? realLocalRuntime : fixtureRuntime;
}

export function getDemoFaultController(): FixtureReplayRuntime {
  return fixtureRuntime;
}

export { probeLocalEngineHost };
