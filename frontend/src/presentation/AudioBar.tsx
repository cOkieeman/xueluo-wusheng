import { useEffect } from 'react';
import { getCachedAsset, type PublicAssetManifest } from '../contracts/assetManifest';
import type { PresentationCue } from '../contracts/public';
import { IconMusic, IconMute } from '../design/icons';
import { audioEngine } from './audioEngine';
import './presentation.css';

interface AudioBarProps {
  manifest?: PublicAssetManifest | null;
  cues?: PresentationCue[];
  trackId: string | null;
  trackTitle: string | null;
  sceneLocation?: string | null;
  endingPhase?: string | null;
  playing: boolean;
  muted: boolean;
  volume: number;
  onTogglePlay: (trackId: string | null, bgmUrl: string | null) => void;
  variant?: 'default' | 'dark';
  compact?: boolean;
}

function resolveSceneBgmId(
  explicitTrackId: string | null,
  sceneLocation: string | null,
  endingPhase: string | null
): { id: string; title: string } {
  if (explicitTrackId && explicitTrackId !== 'bgm_default') {
    return { id: explicitTrackId, title: '' };
  }
  const loc = sceneLocation || '';
  if (endingPhase || /北京城外|渡口|江南|河岸|歇脚/.test(loc)) {
    return { id: 'bgm_spring_thaw', title: '融冰南归' };
  }
  if (/偏院|梳妆|门边|内室|客房|观察院/.test(loc)) {
    return { id: 'bgm_courtyard_whisper', title: '偏院低语' };
  }
  return { id: 'bgm_winter_snow', title: '早春静雪' };
}

/**
 * 《翩翩集》-inspired pill audio control backed by the 3-channel audio engine
 * (`bgm` / `ambience` / `sfx`).
 * - Shares global `playing` state across Desktop/Mobile shells & Settings volume slider.
 * - Plays real antique Ogg Vorbis tracks from PublicAssetManifest when present.
 * - Unlocks cleanly on user gesture and NEVER restarts when trackId stays unchanged (R16).
 */
export function AudioBar({
  manifest = null,
  cues = [],
  trackId,
  trackTitle,
  sceneLocation = null,
  endingPhase = null,
  playing,
  muted,
  volume,
  onTogglePlay,
  variant = 'default',
  compact = false
}: AudioBarProps) {
  const resolvedBgm = resolveSceneBgmId(trackId, sceneLocation, endingPhase);
  const bgmAsset = getCachedAsset(manifest, resolvedBgm.id);
  const bgmUrl = bgmAsset?.url ?? null;
  const effectiveTrackId = bgmAsset ? resolvedBgm.id : trackId;

  const loc = sceneLocation || '';
  const isIndoor =
    /内|屋|房|殿|院门边|梳妆|铺|戏院|观|客房|观察院|偏院|歇脚/.test(loc) &&
    !/门外|路上|场院|街面|城外|渡口|外墙/.test(loc);
  const defaultAmbId = isIndoor ? 'amb_indoor_hearth' : 'amb_winter_wind';
  const defaultAmbUrl = getCachedAsset(manifest, defaultAmbId)?.url ?? null;

  // Adjust winter wind warmth between outdoor scenes and interior rooms
  useEffect(() => {
    audioEngine.setSceneOutdoor(!isIndoor);
  }, [isIndoor]);

  // Sync volume & mute smoothly
  useEffect(() => {
    audioEngine.setVolumeAndMute(volume, muted || !playing);
  }, [volume, muted, playing]);

  // Sync BGM channel on track changes without interrupting unchanged tracks (R16)
  useEffect(() => {
    if (!playing) return;
    void audioEngine.syncBgm(effectiveTrackId, bgmUrl);
  }, [effectiveTrackId, bgmUrl, playing]);

  // Sync ambience (explicit cue or scene-aware real Ogg ambience) & one-shot sfx cues
  useEffect(() => {
    if (!playing || muted || !manifest) return;
    const latestAmbience = [...cues]
      .reverse()
      .find((c) => c.channel === 'ambience' && (c.action === 'play' || c.action === 'stop'));
    if (latestAmbience) {
      if (latestAmbience.action === 'stop') {
        void audioEngine.syncAmbience(null, null);
      } else {
        const ambAsset = getCachedAsset(manifest, latestAmbience.asset_id);
        void audioEngine.syncAmbience(latestAmbience.asset_id, ambAsset?.url ?? null);
      }
    } else if (defaultAmbUrl) {
      void audioEngine.syncAmbience(defaultAmbId, defaultAmbUrl);
    }

    for (const cue of cues) {
      if (cue.channel === 'sfx' && cue.action === 'play') {
        const sfxAsset = getCachedAsset(manifest, cue.asset_id);
        audioEngine.playSfxOnce(cue.cue_id, sfxAsset?.url ?? null);
      }
    }
  }, [cues, manifest, playing, muted, defaultAmbId, defaultAmbUrl]);

  const label = trackTitle || bgmAsset?.title || resolvedBgm.title || '早春静雪';
  const active = playing && !muted;

  return (
    <button
      type="button"
      className={`audio-pill ${variant === 'dark' ? 'on-dark' : ''} ${compact ? 'is-compact' : ''}`}
      onClick={() => onTogglePlay(effectiveTrackId, bgmUrl)}
      aria-pressed={active}
      title={active ? `暂停环境配乐（${label}）` : `开启环境配乐（${label}）`}
    >
      {active ? <IconMusic size={14} /> : <IconMute size={14} />}
      <span className={`audio-pill-dot ${active ? 'is-playing' : ''}`} />
      <span>{active ? '配乐' : '静音'}</span>
      {!compact && (
        <>
          <span className="audio-pill-sep">|</span>
          <span>{label}</span>
        </>
      )}
    </button>
  );
}
