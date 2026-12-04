import { useEffect, useRef, useState } from 'react';
import {
  getCachedAsset,
  getWhitelistedPianpianSprites,
  type PublicAssetEntry,
  type PublicAssetManifest
} from '../contracts/assetManifest';
import type { ActiveStageState, SceneMeta } from '../contracts/public';
import { IconAcoustic } from '../design/icons';
import { audioEngine } from './audioEngine';
import { SnowCanvas } from './SnowCanvas';
import './presentation.css';

interface CharacterStageProps {
  manifest: PublicAssetManifest | null;
  stage: ActiveStageState;
  scene: SceneMeta;
  routeKey?: string;
  mode: 'desktop' | 'mobile-immersive';
  reducedMotion?: boolean;
  demoPreviewSpriteId?: string | null;
  onDemoPreviewSprite?: (assetId: string) => void;
  showExpressionPreviewStrip?: boolean;
  onStageClick?: () => void;
}

const decodedUrlCache = new Set<string>();

function preloadAndDecode(url: string): Promise<void> {
  if (!url || decodedUrlCache.has(url)) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    const finish = () => {
      decodedUrlCache.add(url);
      resolve();
    };
    if (typeof img.decode === 'function') {
      img.decode().then(finish).catch(finish);
    } else {
      img.onload = finish;
      img.onerror = finish;
    }
  });
}

/**
 * Dedicated background mapping across all 17 v20.0 locations using all 11
 * staged 1920x1080 WebP backgrounds in the public asset manifest.
 */
function resolveFallbackBgId(locationLabel: string): string {
  if (/渡口|水路|河岸|江南|船/.test(locationLabel)) {
    return 'bg_river_ferry';
  }
  if (/北京城外|城外|官道|雪路|郊外|路上/.test(locationLabel) && !/永定门/.test(locationLabel)) {
    return 'bg_outside_beijing';
  }
  if (/梳妆/.test(locationLabel)) {
    return 'bg_grooming_room';
  }
  if (/火德观/.test(locationLabel)) {
    return 'bg_huode_temple';
  }
  if (/痘神庙|晾衣/.test(locationLabel)) {
    return 'bg_pox_temple';
  }
  if (/观察院|东偏院|收容|客栈|木料行|歇脚|住处/.test(locationLabel)) {
    return 'bg_observation_ward';
  }
  if (/王府|主府|花朝|夜宴/.test(locationLabel)) {
    return 'bg_prince_residence';
  }
  if (/街面|书坊|衣饰铺|戏院/.test(locationLabel)) {
    return 'bg_city_street';
  }
  if (/偏院门边|偏院/.test(locationLabel) && !/门外|外墙|墙/.test(locationLabel)) {
    return 'bg_courtyard_interior_quiet';
  }
  if (/门外|外墙|墙/.test(locationLabel) && !/永定门/.test(locationLabel)) {
    return 'bg_courtyard_outer_wall';
  }
  return 'bg_yongding_gate_dusk';
}

function getSnowIntensity(scene: SceneMeta): 'none' | 'light' | 'snowing' {
  const loc = scene.location_label || '';
  const isIndoor =
    /门边|东偏院|梳妆|衣饰铺|戏院|后场|主府/.test(loc) && !/门外|路上|城外|场院/.test(loc);
  if (isIndoor) return 'none';
  if (/二月十三|二月十四|二月十五/.test(scene.lunar_date || '')) return 'snowing';
  if (/永定门|路上|城外|门外|场院|街面|痘神庙/.test(loc)) return 'light';
  return 'none';
}

type TimeMood = 'dawn' | 'day' | 'dusk' | 'night';

function getTimeMood(timeOfDay: string): TimeMood {
  if (/夜|晚|子|亥|丑|深宵|更|灯|烛/.test(timeOfDay)) return 'night';
  if (/暮|傍晚|黄昏|日落|酉|申/.test(timeOfDay)) return 'dusk';
  if (/晨|早|清早|卯|辰|寅|拂晓/.test(timeOfDay)) return 'dawn';
  return 'day';
}

/**
 * Theatrical Character & Background Stage.
 * Defensively enforces R14/R15 visibility rules:
 * NEVER renders any character sprite unless visibility_mode === 'face_to_face'.
 */
export function CharacterStage({
  manifest,
  stage,
  scene,
  routeKey = '',
  mode,
  reducedMotion = false,
  demoPreviewSpriteId,
  onDemoPreviewSprite,
  showExpressionPreviewStrip = false,
  onStageClick
}: CharacterStageProps) {
  const bgAsset =
    getCachedAsset(manifest, stage.background_asset_id) ??
    getCachedAsset(manifest, resolveFallbackBgId(scene.location_label));

  // Double-buffered pre-decoded background crossfade (zero blank-frame flash)
  const [shownBg, setShownBg] = useState<PublicAssetEntry | null>(bgAsset);
  const [prevBg, setPrevBg] = useState<PublicAssetEntry | null>(null);
  const initializedBgRef = useRef(false);
  const shownBgUrlRef = useRef<string | null>(bgAsset?.url ?? null);

  useEffect(() => {
    const nextUrl = bgAsset?.url ?? null;
    if (nextUrl === shownBgUrlRef.current) return;
    let cancelled = false;
    let clearTimer: number | null = null;

    const commit = () => {
      if (cancelled) return;
      const hadPrev = Boolean(shownBgUrlRef.current);
      if (initializedBgRef.current && nextUrl && hadPrev) {
        audioEngine.playUiSfx('scene');
      }
      initializedBgRef.current = true;
      setShownBg((current) => {
        setPrevBg(current);
        return bgAsset;
      });
      shownBgUrlRef.current = nextUrl;
      clearTimer = window.setTimeout(() => setPrevBg(null), 500);
    };

    if (nextUrl) {
      void preloadAndDecode(nextUrl).then(commit);
    } else {
      commit();
    }

    return () => {
      cancelled = true;
      if (clearTimer !== null) window.clearTimeout(clearTimer);
    };
  }, [bgAsset]);

  // Strict defensive visibility lock: behind_wall / unknown_voice / offstage NEVER renders face sprite.
  // Inside face_to_face only, hold the last expression (or fallback to neutral exp_01) if a turn omits expression.
  const canShowCharacter = stage.visibility_mode === 'face_to_face';
  const lastFaceSpriteRef = useRef<{ route: string; assetId: string } | null>(null);

  if (!canShowCharacter) {
    lastFaceSpriteRef.current = null;
  } else if (stage.character_asset_id) {
    lastFaceSpriteRef.current = { route: routeKey, assetId: stage.character_asset_id };
  }

  const effectiveSpriteId = canShowCharacter
    ? demoPreviewSpriteId ||
      stage.character_asset_id ||
      (lastFaceSpriteRef.current?.route === routeKey
        ? lastFaceSpriteRef.current.assetId
        : null) ||
      'char_pianpian_exp_01'
    : null;
  const spriteAsset = getCachedAsset(manifest, effectiveSpriteId);

  // Zero-jitter pre-decoded double-buffered sprite crossfade + subtle expression-shift alive cue
  const [shownUrl, setShownUrl] = useState<string | null>(spriteAsset?.url ?? null);
  const [prevUrl, setPrevUrl] = useState<string | null>(null);
  const [expressionShiftTick, setExpressionShiftTick] = useState(0);
  const shownSpriteUrlRef = useRef<string | null>(spriteAsset?.url ?? null);

  useEffect(() => {
    const nextUrl = spriteAsset?.url ?? null;
    if (nextUrl === shownSpriteUrlRef.current) return;
    let cancelled = false;
    let clearTimer: number | null = null;

    const commit = () => {
      if (cancelled) return;
      const hadPrevSprite = Boolean(shownSpriteUrlRef.current);
      setShownUrl((current) => {
        setPrevUrl(current);
        return nextUrl;
      });
      shownSpriteUrlRef.current = nextUrl;
      if (hadPrevSprite && nextUrl) {
        setExpressionShiftTick((n) => n + 1);
      }
      clearTimer = window.setTimeout(() => setPrevUrl(null), 240);
    };

    if (nextUrl) {
      void preloadAndDecode(nextUrl).then(commit);
    } else {
      commit();
    }

    return () => {
      cancelled = true;
      if (clearTimer !== null) window.clearTimeout(clearTimer);
    };
  }, [spriteAsset?.url]);

  // Gently pre-warm whitelisted expressions once face-to-face begins (WebP ~217KB each)
  const whitelistedSprites = getWhitelistedPianpianSprites(manifest);
  useEffect(() => {
    if (!canShowCharacter || whitelistedSprites.length === 0) return;
    const timer = window.setTimeout(() => {
      for (const sp of whitelistedSprites.slice(0, 6)) {
        void preloadAndDecode(sp.url);
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [canShowCharacter, whitelistedSprites]);

  // Transient scene transition plaque ONLY on genuine in-campaign location change
  const [scenePlaque, setScenePlaque] = useState<{ location: string; time: string } | null>(null);
  const prevSceneRef = useRef<{ route: string; location: string }>({
    route: routeKey,
    location: scene.location_label
  });

  useEffect(() => {
    const prev = prevSceneRef.current;
    prevSceneRef.current = { route: routeKey, location: scene.location_label };
    if (prev.route !== routeKey) {
      setScenePlaque(null);
      return;
    }
    if (!prev.location || !scene.location_label || prev.location === scene.location_label) {
      return;
    }
    setScenePlaque({
      location: scene.location_label,
      time: `${scene.lunar_date} · ${scene.time_of_day}`
    });
    const timer = window.setTimeout(() => setScenePlaque(null), 2600);
    return () => window.clearTimeout(timer);
  }, [routeKey, scene.location_label, scene.lunar_date, scene.time_of_day]);

  const snowIntensity = getSnowIntensity(scene);
  const timeMood = getTimeMood(scene.time_of_day || '');

  return (
    <div
      className={`stage-root mode-${mode} mood-${timeMood}`}
      onClick={onStageClick}
      role={onStageClick ? 'button' : undefined}
      tabIndex={onStageClick ? 0 : undefined}
      onKeyDown={
        onStageClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onStageClick();
              }
            }
          : undefined
      }
      aria-label={onStageClick ? '切换戏台与书卷视图' : '场景与人物戏台'}
    >
      {prevBg && (
        <div
          className="stage-bg-layer is-exiting"
          style={{
            backgroundImage: `url(${prevBg.url})`,
            backgroundPosition: `${Math.round((prevBg.focal_x ?? 0.5) * 100)}% ${Math.round((prevBg.focal_y ?? 0.45) * 100)}%`
          }}
        />
      )}

      {shownBg && (
        <div
          className={`stage-bg-layer ${canShowCharacter ? 'is-dimmed' : ''}`}
          style={{
            backgroundImage: `url(${shownBg.url})`,
            backgroundPosition: `${Math.round((shownBg.focal_x ?? 0.5) * 100)}% ${Math.round((shownBg.focal_y ?? 0.45) * 100)}%`
          }}
        />
      )}

      <div className={`stage-time-tint mood-${timeMood}`} />
      <div className="stage-atmosphere" />

      {snowIntensity !== 'none' && (
        <SnowCanvas intensity={snowIntensity} disabled={reducedMotion} />
      )}

      {canShowCharacter && shownUrl && <div className="stage-figure-halo" />}

      {canShowCharacter && (
        <div className="stage-sprite-wrap">
          {prevUrl && (
            <img
              src={prevUrl}
              alt=""
              className="stage-sprite-img"
              style={{ opacity: 0 }}
              draggable={false}
            />
          )}
          {shownUrl && (
            <img
              key={expressionShiftTick > 0 ? `exp_${expressionShiftTick}` : 'exp_init'}
              src={shownUrl}
              alt={stage.character_display_name ?? '林翩翩'}
              className={`stage-sprite-img ${expressionShiftTick > 0 ? 'is-expression-shift' : ''}`}
              style={{ opacity: 1 }}
              draggable={false}
            />
          )}
        </div>
      )}

      {/* Transient location-change title plaque */}
      {scenePlaque && (
        <div className="stage-scene-plaque" role="status" aria-live="polite">
          <span className="stage-scene-plaque-loc">{scenePlaque.location}</span>
          <span className="stage-scene-plaque-time tabular">{scenePlaque.time}</span>
        </div>
      )}

      {/* Behind-wall or unknown-voice acoustic indicator — zero face, zero leaked identity */}
      {!canShowCharacter &&
        (stage.visibility_mode === 'behind_wall' || stage.visibility_mode === 'unknown_voice') && (
          <div className="stage-acoustic-pill">
            <IconAcoustic size={17} />
            <span>
              {stage.visibility_mode === 'unknown_voice' ? '门内有声' : '隔门闻声'}
            </span>
          </div>
        )}

      {/* Optional S02 whitelisted expression quick-preview strip (demo verification aid) */}
      {showExpressionPreviewStrip &&
        canShowCharacter &&
        mode === 'desktop' &&
        onDemoPreviewSprite &&
        whitelistedSprites.length > 0 && (
          <div
            className="stage-exp-strip"
            onClick={(e) => e.stopPropagation()}
            aria-label="临时立绘差分预览（S02 白名单）"
          >
            {whitelistedSprites.map((sp) => (
              <button
                key={sp.asset_id}
                type="button"
                className={`stage-exp-chip ${effectiveSpriteId === sp.asset_id ? 'is-current' : ''}`}
                onClick={() => onDemoPreviewSprite(sp.asset_id)}
                title={`预览临时差分：${sp.expression_label}`}
              >
                {sp.expression_label}
              </button>
            ))}
          </div>
        )}

      {/* Quiet scene footer on desktop stage */}
      {mode === 'desktop' && (
        <div className="stage-footer-bar">
          <div className="stage-scene-tag">
            <span className="stage-scene-location">{scene.location_label}</span>
            <span className="stage-scene-date tabular">
              {scene.lunar_date} · {scene.time_of_day}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
