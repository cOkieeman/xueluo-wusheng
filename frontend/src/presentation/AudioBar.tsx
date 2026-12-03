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
  playing: boolean;
  muted: boolean;
  volume: number;
  onTogglePlay: (trackId: string | null, bgmUrl: string | null) => void;
  variant?: 'default' | 'dark';
  compact?: boolean;
}

/**
 * 《翩翩集》-inspired pill audio control backed by the 3-channel audio engine
 * (`bgm` / `ambience` / `sfx`).
 * - Shares global `playing` state across Desktop/Mobile shells & Settings volume slider.
 * - Unlocks cleanly on user gesture and NEVER restarts when trackId stays unchanged (R16).
 */
export function AudioBar({
  manifest = null,
  cues = [],
  trackId,
  trackTitle,
  sceneLocation = null,
  playing,
  muted,
  volume,
  onTogglePlay,
  variant = 'default',
  compact = false
}: AudioBarProps) {
  const bgmUrl = trackId ? (getCachedAsset(manifest, trackId)?.url ?? null) : null;

  // Adjust winter wind warmth between outdoor scenes and interior rooms
  useEffect(() => {
    const loc = sceneLocation || '';
    const isIndoor =
      /内|屋|房|殿|院门边|梳妆|铺|戏院|观/.test(loc) && !/门外|路上|场院|街面|城外/.test(loc);
    audioEngine.setSceneOutdoor(!isIndoor);
  }, [sceneLocation]);

  // Sync volume & mute smoothly
  useEffect(() => {
    audioEngine.setVolumeAndMute(volume, muted || !playing);
  }, [volume, muted, playing]);

  // Sync BGM channel on track changes without interrupting unchanged tracks
  useEffect(() => {
    if (!playing) return;
    void audioEngine.syncBgm(trackId, bgmUrl);
  }, [trackId, bgmUrl, playing]);

  // Sync ambience & one-shot sfx cues approved by the runtime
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
    }

    for (const cue of cues) {
      if (cue.channel === 'sfx' && cue.action === 'play') {
        const sfxAsset = getCachedAsset(manifest, cue.asset_id);
        audioEngine.playSfxOnce(cue.cue_id, sfxAsset?.url ?? null);
      }
    }
  }, [cues, manifest, playing, muted]);

  const label = trackTitle || '早春静雪';
  const active = playing && !muted;

  return (
    <button
      type="button"
      className={`audio-pill ${variant === 'dark' ? 'on-dark' : ''} ${compact ? 'is-compact' : ''}`}
      onClick={() => onTogglePlay(trackId, bgmUrl)}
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
