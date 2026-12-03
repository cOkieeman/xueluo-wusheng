import { useEffect, useRef, useState } from 'react';
import {
  IconArchive,
  IconBookOpen,
  IconClose,
  IconMenu,
  IconMoon,
  IconScroll,
  IconSliders,
  IconSun,
  IconUserNote
} from '../design/icons';
import { HistoryArchiveView } from '../history/HistoryArchiveView';
import { subscribeAndroidBackButton, subscribeKeyboardHeight } from '../platform/bridge';
import { PlayComposer } from '../play/PlayComposer';
import { StatusDrawer } from '../play/StatusDrawer';
import { AudioBar } from '../presentation/AudioBar';
import { CharacterStage } from '../presentation/CharacterStage';
import { NovelReader } from '../reader/NovelReader';
import type { GameSessionController, NavSection } from '../session/useGameSession';
import { SettingsView } from '../settings/SettingsView';
import { TitleView } from './TitleView';
import './shell.css';

interface MobileShellProps {
  session: GameSessionController;
}

type SheetState = 'balanced' | 'reading' | 'gaze';

/**
 * Standalone Android APK Mobile Shell:
 * Combines Meiju's full-bleed theatrical stage presence with 《雪落无声》's continuous novel flow
 * via a finger-tracked 3-state Xuan-paper scroll sheet (`balanced` / `reading` / `gaze`).
 */
export function MobileShell({ session }: MobileShellProps) {
  const { section, setSection, snapshot, blocks, prefs, updatePrefs, manifest, busy } = session;
  const [sheetState, setSheetState] = useState<SheetState>('balanced');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);
  const touchStartYRef = useRef<number | null>(null);

  const handleSheetTouchStart = (e: React.TouchEvent) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
    setDragOffsetY(0);
    setIsDraggingSheet(true);
  };

  const handleSheetTouchMove = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null) return;
    const curY = e.touches[0]?.clientY ?? touchStartYRef.current;
    const rawDy = curY - touchStartYRef.current;
    // Soft rubber-band damping when dragging beyond bounds
    const maxUp = sheetState === 'reading' ? -28 : -220;
    const maxDown = sheetState === 'gaze' ? 28 : 240;
    const clamped = Math.max(maxUp, Math.min(maxDown, rawDy));
    setDragOffsetY(clamped);
  };

  const handleSheetTouchEnd = (e: React.TouchEvent) => {
    setIsDraggingSheet(false);
    setDragOffsetY(0);
    if (touchStartYRef.current === null) return;
    const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
    const dy = endY - touchStartYRef.current;
    touchStartYRef.current = null;
    if (Math.abs(dy) < 34) return;
    if (dy < 0) {
      // Swipe up: expand reading area
      setSheetState((prev) => (prev === 'gaze' ? 'balanced' : 'reading'));
    } else {
      // Swipe down: reveal theatrical stage
      setSheetState((prev) => (prev === 'reading' ? 'balanced' : 'gaze'));
    }
  };

  // Automatically collapse stage into `reading` mode whenever Android soft keyboard appears (F02 / R23)
  useEffect(() => {
    return subscribeKeyboardHeight((px) => {
      if (px > 0) {
        setSheetState('reading');
      }
    });
  }, []);

  // Android hardware back button: close drawer / gallery / CG or return to Title cleanly
  useEffect(() => {
    return subscribeAndroidBackButton(() => {
      if (statusOpen) {
        setStatusOpen(false);
        return true;
      }
      if (drawerOpen) {
        setDrawerOpen(false);
        return true;
      }
      if (session.galleryCgAssetId) {
        session.setGalleryCgAssetId(null);
        return true;
      }
      if (section !== 'title') {
        setSection('title');
        return true;
      }
      return false;
    });
  }, [statusOpen, drawerOpen, section, session, setSection]);

  // Latest spoken/narrative line for Meiju-style full-stage Gaze mode
  const latestBlock = [...blocks]
    .reverse()
    .find((b) => b.kind === 'dialogue' || b.kind === 'narration');
  const latestLine = latestBlock
    ? {
        speaker: latestBlock.speaker?.display_name,
        text: latestBlock.text
      }
    : null;

  const isPlay = section === 'play' && Boolean(snapshot);
  const isCompactTopbar = isPlay && sheetState === 'reading';
  const routeKey = snapshot ? `${snapshot.campaign_id}:${snapshot.branch_id}` : '';

  const navigate = (next: NavSection) => {
    setSection(next);
    setDrawerOpen(false);
  };

  return (
    <div className="mobile-shell">
      {/* Safe-area Top Bar (compresses gently in pure-reading state for extra text lines) */}
      <header className={`mobile-topbar ${isPlay ? '' : 'on-paper'} ${isCompactTopbar ? 'is-compact' : ''}`}>
        <div className="mobile-scene-pill">
          <span className="mobile-scene-loc">
            {isPlay && snapshot ? snapshot.scene.location_label : '哀鸿 · 雪落无声'}
          </span>
          <span className="mobile-scene-sub tabular">
            {isPlay && snapshot
              ? `${snapshot.scene.lunar_date} · ${snapshot.scene.time_of_day}`
              : '顺治六年 · 早春北京'}
          </span>
        </div>

        <AudioBar
          manifest={manifest}
          cues={session.cues}
          trackId={snapshot?.active_stage.bgm_asset_id ?? 'bgm_default'}
          trackTitle={snapshot?.active_stage.bgm_title ?? '静雪'}
          sceneLocation={snapshot?.scene.location_label ?? null}
          playing={session.audioPlaying}
          muted={prefs.audioMuted}
          volume={prefs.audioVolume}
          onTogglePlay={(tid, url) => void session.toggleAudioPlayback(tid, url)}
          variant={isPlay ? 'dark' : 'default'}
          compact={true}
        />

        <button
          type="button"
          className="icon-btn"
          style={{ width: 40, height: 40, color: 'inherit' }}
          onClick={() => setDrawerOpen(true)}
          aria-label="打开菜单"
        >
          <IconMenu size={20} />
        </button>
      </header>

      {/* Play Screen kept mounted when snapshot exists so scroll position survives tab & gaze switches */}
      {snapshot && (
        <div
          className={isPlay ? '' : 'is-hidden-pane'}
          style={{ position: 'absolute', inset: 0, pointerEvents: isPlay ? 'auto' : 'none' }}
        >
          <div className="mobile-stage-backdrop">
            <CharacterStage
              manifest={manifest}
              stage={snapshot.active_stage}
              scene={snapshot.scene}
              routeKey={routeKey}
              mode={sheetState === 'gaze' ? 'mobile-gaze' : 'mobile-balanced'}
              reducedMotion={prefs.reducedMotion || !isPlay}
              latestLine={latestLine}
              onStageClick={() =>
                setSheetState((prev) => (prev === 'gaze' ? 'balanced' : 'gaze'))
              }
            />
          </div>

          <section
            className={`mobile-scroll-sheet state-${sheetState} ${isDraggingSheet ? 'is-dragging' : ''}`}
            style={
              isDraggingSheet && dragOffsetY !== 0
                ? { transform: `translateY(${dragOffsetY}px)` }
                : undefined
            }
            aria-label="书卷阅读区"
          >
            <div
              className="mobile-sheet-header"
              onTouchStart={handleSheetTouchStart}
              onTouchMove={handleSheetTouchMove}
              onTouchEnd={handleSheetTouchEnd}
              onTouchCancel={() => {
                setIsDraggingSheet(false);
                setDragOffsetY(0);
                touchStartYRef.current = null;
              }}
            >
              <button
                type="button"
                className="mobile-sheet-grabber-btn"
                onClick={() =>
                  setSheetState((prev) =>
                    prev === 'balanced' ? 'reading' : prev === 'reading' ? 'gaze' : 'balanced'
                  )
                }
                aria-label="切换阅读高度"
              >
                <span className="mobile-grabber-bar" />
              </button>

              <div className="mobile-sheet-controls">
                <button
                  type="button"
                  className={`mobile-sheet-mode-btn ${sheetState === 'gaze' ? 'is-active' : ''}`}
                  onClick={() => setSheetState('gaze')}
                >
                  赏画
                </button>
                <button
                  type="button"
                  className={`mobile-sheet-mode-btn ${sheetState === 'balanced' ? 'is-active' : ''}`}
                  onClick={() => setSheetState('balanced')}
                >
                  图文
                </button>
                <button
                  type="button"
                  className={`mobile-sheet-mode-btn ${sheetState === 'reading' ? 'is-active' : ''}`}
                  onClick={() => setSheetState('reading')}
                >
                  纯读
                </button>
              </div>
            </div>

            <div className={`workspace-pane ${sheetState === 'gaze' ? 'is-hidden-pane' : ''}`}>
              <NovelReader
                snapshot={snapshot}
                blocks={blocks}
                busy={busy}
                isVisible={isPlay && sheetState !== 'gaze'}
                isGenerating={session.isGenerating}
                pendingUserInput={session.pendingUserInput}
                onConfirmIntro={() => void session.dispatchCommand('confirm_intro')}
                onSkipIntro={() => void session.dispatchCommand('skip_intro')}
                onSelectSpecialty={(key) => void session.selectSpecialty(key)}
                onConfirmGmRoll={() => void session.dispatchCommand('confirm_decision_gm_roll')}
                onChooseSelfRoll={() => void session.dispatchCommand('choose_player_self_roll')}
                onSubmitPlayerRoll={(raw) =>
                  void session.dispatchCommand('submit_player_roll', { raw_roll: raw })
                }
                onCancelDecision={() => void session.dispatchCommand('cancel_decision')}
                onAdoptCandidate={(cid) =>
                  void session.dispatchCommand('adopt_candidate', { candidate_id: cid })
                }
                onStopGeneration={() => void session.dispatchCommand('stop_generation')}
                onRetryTurn={() => void session.dispatchCommand('regenerate_latest')}
                onRestoreInput={() => session.restoreLastInputToDraft()}
                onCopyText={() => session.showToast('已复制该段文字')}
                onBacktrackTurn={(tid) =>
                  void session.dispatchCommand('backtrack_to_turn', { turn_id: tid }).then((ok) => {
                    if (ok) session.showToast('已从该节点另起支线');
                  })
                }
                onReviseTurn={(tid, text) => session.reviseExpression(tid, text)}
                onEditFactTurn={(tid, text) => session.editFact(tid, text)}
                onReadingBlockChange={(bid) => session.saveReadingPosition(bid)}
                onUserScrollDirection={(scrollingUp) => {
                  if (scrollingUp && sheetState === 'balanced') {
                    setSheetState('reading');
                  }
                }}
              />

              <PlayComposer
                snapshot={snapshot}
                draft={session.draft}
                composerMode={session.composerMode}
                busy={busy}
                errorBanner={session.errorBanner}
                focusSeq={session.composerFocusSeq}
                onDraftChange={session.updateDraft}
                onModeChange={session.setComposerMode}
                onSend={() => void session.sendInput()}
                onQuickAction={(text) => void session.sendQuickAction(text)}
                onContinue={() => void session.dispatchCommand('continue_narration')}
                onFastForward={(minutes) => void session.fastForward(minutes)}
                onRegenerate={() => void session.dispatchCommand('regenerate_latest')}
                onStop={() => void session.dispatchCommand('stop_generation')}
                onSyncConflict={() => void session.syncAfterConflict()}
                onRetryOperation={() => void session.retryFailedCommand()}
                onOpenModelSettings={() => setSection('settings')}
                onDismissError={() => session.setErrorBanner(null)}
                onInputFocus={() => setSheetState('reading')}
                compactReading={sheetState === 'reading'}
                showQuickPrompts={prefs.developerMode}
              />
            </div>
          </section>
        </div>
      )}

      <div className={`mobile-page-host ${isPlay ? 'is-hidden-pane' : ''}`}>
        <div className={`workspace-pane ${section === 'title' ? '' : 'is-hidden-pane'}`}>
          <TitleView session={session} active={section === 'title'} />
        </div>
        <div className={`workspace-pane ${section === 'archive' ? '' : 'is-hidden-pane'}`}>
          <HistoryArchiveView session={session} active={section === 'archive'} />
        </div>
        <div className={`workspace-pane ${section === 'settings' ? '' : 'is-hidden-pane'}`}>
          <SettingsView session={session} active={section === 'settings'} />
        </div>
      </div>

      {/* Slide-over Mobile Drawer */}
      {drawerOpen && (
        <div
          className="mobile-drawer-backdrop"
          onClick={() => setDrawerOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="导航菜单"
        >
          <div className="mobile-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-drawer-head">
              <span
                style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: 17,
                  fontWeight: 600,
                  letterSpacing: '0.08em'
                }}
              >
                哀鸿 · 雪落无声
              </span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setDrawerOpen(false)}
                aria-label="关闭菜单"
              >
                <IconClose size={18} />
              </button>
            </div>

            <nav className="desktop-nav-list">
              <button
                type="button"
                className={`desktop-nav-item ${section === 'title' ? 'is-active' : ''}`}
                onClick={() => navigate('title')}
              >
                <IconScroll size={18} />
                <span>卷首</span>
              </button>
              <button
                type="button"
                className={`desktop-nav-item ${section === 'play' ? 'is-active' : ''}`}
                disabled={!snapshot}
                onClick={() => navigate('play')}
              >
                <IconBookOpen size={18} />
                <span>行记</span>
              </button>
              <button
                type="button"
                className={`desktop-nav-item ${section === 'archive' ? 'is-active' : ''}`}
                onClick={() => navigate('archive')}
              >
                <IconArchive size={18} />
                <span>旧卷</span>
              </button>
              <button
                type="button"
                className={`desktop-nav-item ${section === 'settings' ? 'is-active' : ''}`}
                onClick={() => navigate('settings')}
              >
                <IconSliders size={18} />
                <span>小笺</span>
              </button>
            </nav>

            <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {snapshot && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ minHeight: 44 }}
                  onClick={() => {
                    setDrawerOpen(false);
                    setStatusOpen(true);
                  }}
                >
                  <IconUserNote size={16} />
                  <span>方知宥近况</span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost"
                style={{ minHeight: 44 }}
                onClick={() => updatePrefs({ theme: prefs.theme === 'paper' ? 'ink' : 'paper' })}
              >
                {prefs.theme === 'paper' ? <IconMoon size={16} /> : <IconSun size={16} />}
                <span>{prefs.theme === 'paper' ? '切至寒夜墨卷' : '切至宣纸日卷'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <StatusDrawer
        open={statusOpen}
        snapshot={snapshot}
        onClose={() => setStatusOpen(false)}
        onOpenArchive={() => setSection('archive')}
      />
    </div>
  );
}
