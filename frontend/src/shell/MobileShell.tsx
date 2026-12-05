import { useEffect, useRef, useState } from 'react';
import {
  IconArchive,
  IconBookOpen,
  IconChevronDown,
  IconClose,
  IconExpand,
  IconEye,
  IconEyeOff,
  IconMenu,
  IconMoon,
  IconScroll,
  IconSliders,
  IconSun,
  IconUserNote
} from '../design/icons';
import { HistoryArchiveView } from '../history/HistoryArchiveView';
import {
  dismissKeyboard,
  isEditableElementFocused,
  subscribeAndroidBackButton,
  subscribeKeyboardState,
  triggerHaptic
} from '../platform/bridge';
import { MobilePlayBar } from '../play/MobilePlayBar';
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

/**
 * Native Mobile Visual-Novel / Companion Shell (Scheme A):
 * - Full-bleed character & background stage ALWAYS stays present behind the UI so every
 *   expression change is immediately visible and NEVER gets covered by accidental scroll/keyboard locks.
 * - Default play mode renders a soft feathered lower translucent novel flow (~46% height)
 *   + sleek single-row MobilePlayBar (`[ + ] [ Input ] [ Send ]`).
 * - One-tap Eye toggle (`hideUi`) cleanly hides text for unobstructed art viewing (tap anywhere to restore).
 * - Explicit `展卷回看` button opens full-height Xuan-paper / Night-ink history reader on demand.
 */
export function MobileShell({ session }: MobileShellProps) {
  const { section, setSection, snapshot, blocks, prefs, updatePrefs, manifest, busy } = session;
  const [hideUi, setHideUi] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const lastKbClosedAtRef = useRef(0);
  const lastBackExitRef = useRef(0);

  // Track Android soft keyboard state + stable portrait viewport height.
  // Never double-lifts under Android adjustResize and never squashes the full-bleed portrait!
  useEffect(() => {
    let wasOpen = false;
    return subscribeKeyboardState((kb) => {
      if (wasOpen && !kb.open) {
        lastKbClosedAtRef.current = Date.now();
      }
      wasOpen = kb.open;
      setKeyboardOpen(kb.open);
      if (kb.open) {
        setHideUi(false);
      }
    });
  }, []);

  // Reset transient overlays cleanly when leaving Play screen
  useEffect(() => {
    if (section !== 'play') {
      setHideUi(false);
      setHistoryExpanded(false);
    }
  }, [section]);

  // Android hardware back button hierarchy: Status -> Drawer -> CG -> Clean Gaze -> History Sheet -> Title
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
      if (session.activeCgCue) {
        session.setActiveCgCue(null);
        return true;
      }
      if (session.galleryCgAssetId) {
        session.setGalleryCgAssetId(null);
        return true;
      }
      if (hideUi) {
        setHideUi(false);
        return true;
      }
      if (historyExpanded) {
        setHistoryExpanded(false);
        return true;
      }
      if (section !== 'title') {
        setSection('title');
        return true;
      }
      // Double-back-to-exit guard on Title screen so accidental edge-swipes never quit the game
      const now = Date.now();
      if (now - lastBackExitRef.current > 2000) {
        lastBackExitRef.current = now;
        session.showToast('再按一次退出「雪落无声」');
        return true;
      }
      return false;
    });
  }, [statusOpen, drawerOpen, hideUi, historyExpanded, section, session, setSection]);

  const isPlay = section === 'play' && Boolean(snapshot);
  const isTitle = section === 'title';
  const routeKey = snapshot ? `${snapshot.campaign_id}:${snapshot.branch_id}` : '';

  const navigate = (next: NavSection) => {
    triggerHaptic('light');
    setSection(next);
    setDrawerOpen(false);
  };

  return (
    <div className={`mobile-shell ${isTitle ? 'is-title-mode' : ''}`}>
      {/* Top HUD:
          - On Title: discreet floating top-right Audio + Theme toggle over the full-bleed cover
          - On Play: transparent gradient HUD with scene title + Eye + Audio + Menu
          - On Archive / Settings: crisp paper/ink top bar */}
      {isTitle ? (
        <header className="mobile-topbar is-title-float">
          <div className="mobile-topbar-actions">
            <AudioBar
              manifest={manifest}
              cues={session.cues}
              trackId={snapshot?.active_stage.bgm_asset_id ?? 'bgm_default'}
              trackTitle={snapshot?.active_stage.bgm_title ?? null}
              sceneLocation={snapshot?.scene.location_label ?? null}
              endingPhase={snapshot?.ending?.phase ?? null}
              playing={session.audioPlaying}
              muted={prefs.audioMuted}
              volume={prefs.audioVolume}
              onTogglePlay={(tid, url) => void session.toggleAudioPlayback(tid, url)}
              variant="dark"
              compact={true}
            />
            <button
              type="button"
              className="mobile-hud-icon-btn is-glass"
              onClick={() => {
                triggerHaptic('light');
                updatePrefs({ theme: prefs.theme === 'paper' ? 'ink' : 'paper' });
              }}
              aria-label={prefs.theme === 'paper' ? '切至寒夜墨卷' : '切至宣纸日卷'}
              title={prefs.theme === 'paper' ? '切至寒夜墨卷' : '切至宣纸日卷'}
            >
              {prefs.theme === 'paper' ? <IconMoon size={16} /> : <IconSun size={16} />}
            </button>
          </div>
        </header>
      ) : (
        <header
          className={`mobile-topbar ${isPlay && !historyExpanded ? 'is-floating' : 'on-paper'} ${isPlay && hideUi ? 'is-hidden-hud' : ''}`}
        >
          <div className="mobile-scene-pill">
            <span className="mobile-scene-loc">
              {isPlay && snapshot
                ? snapshot.scene.location_label
                : section === 'archive'
                  ? '旧卷 · 画卷与支线'
                  : '小笺 · 偏好与模型'}
            </span>
            <span className="mobile-scene-sub tabular">
              {isPlay && snapshot
                ? `${snapshot.scene.lunar_date} · ${snapshot.scene.time_of_day}`
                : '哀鸿 · 雪落无声'}
            </span>
          </div>

          <div className="mobile-topbar-actions">
            {isPlay && !historyExpanded && (
              <button
                type="button"
                className="mobile-hud-icon-btn"
                onClick={() => {
                  triggerHaptic('light');
                  setHideUi(true);
                }}
                aria-label="隐藏文字纯赏画面"
                title="隐文赏画"
              >
                <IconEye size={18} />
              </button>
            )}

            <AudioBar
              manifest={manifest}
              cues={session.cues}
              trackId={snapshot?.active_stage.bgm_asset_id ?? 'bgm_default'}
              trackTitle={snapshot?.active_stage.bgm_title ?? null}
              sceneLocation={snapshot?.scene.location_label ?? null}
              endingPhase={snapshot?.ending?.phase ?? null}
              playing={session.audioPlaying}
              muted={prefs.audioMuted}
              volume={prefs.audioVolume}
              onTogglePlay={(tid, url) => void session.toggleAudioPlayback(tid, url)}
              variant={isPlay && !historyExpanded ? 'dark' : 'default'}
              compact={true}
            />

            <button
              type="button"
              className="mobile-hud-icon-btn"
              onClick={() => {
                triggerHaptic('light');
                setDrawerOpen(true);
              }}
              aria-label="打开菜单"
            >
              <IconMenu size={20} />
            </button>
          </div>
        </header>
      )}

      {/* Play Screen kept mounted when snapshot exists so scroll position survives tab switches */}
      {snapshot && (
        <div
          className={isPlay ? 'mobile-play-root' : 'is-hidden-pane'}
          style={{ pointerEvents: isPlay ? 'auto' : 'none' }}
        >
          {/* Full-bleed permanent theatrical stage — tap upper character space to toggle clean art view */}
          <div className="mobile-stage-backdrop">
            <CharacterStage
              manifest={manifest}
              stage={snapshot.active_stage}
              scene={snapshot.scene}
              routeKey={routeKey}
              mode="mobile-immersive"
              reducedMotion={prefs.reducedMotion || !isPlay}
              onStageClick={() => {
                // Tapping upper portrait while typing dismisses the soft keyboard first,
                // instead of accidentally hiding the UI into Clean Gaze.
                const recentlyClosedKb = Date.now() - lastKbClosedAtRef.current < 420;
                if (keyboardOpen || isEditableElementFocused() || recentlyClosedKb) {
                  dismissKeyboard();
                  return;
                }
                if (hideUi) {
                  setHideUi(false);
                } else if (!historyExpanded) {
                  setHideUi(true);
                }
              }}
            />
          </div>

          {/* Discreet floating restore cue when UI is hidden for unobstructed art viewing */}
          {hideUi && (
            <button
              type="button"
              className="mobile-restore-ui-pill"
              onClick={() => setHideUi(false)}
              aria-label="恢复文字与操作栏"
            >
              <IconEyeOff size={14} />
              <span>轻触恢复正文</span>
            </button>
          )}

          {/* Lower Feathered Translucent Text Flow (default) OR Full-Height Xuan-Paper History Sheet */}
          <section
            className={`mobile-immersive-dock ${historyExpanded ? 'is-expanded-history' : 'is-overlay'} ${hideUi ? 'is-hidden-ui' : ''}`}
            aria-label={historyExpanded ? '全屏长文回看' : '剧情阅读流'}
          >
            {historyExpanded ? (
              <div className="mobile-history-bar">
                <span className="mobile-history-bar-title">
                  {snapshot.scene.location_label} · 长文回看
                </span>
                <button
                  type="button"
                  className="mobile-history-close-btn"
                  onClick={() => setHistoryExpanded(false)}
                >
                  <IconChevronDown size={15} />
                  <span>返回戏台</span>
                </button>
              </div>
            ) : (
              <div className="mobile-veil-head">
                <button
                  type="button"
                  className="mobile-veil-expand-btn"
                  onClick={() => setHistoryExpanded(true)}
                  aria-label="展开全屏长文回看"
                  title="展卷回看"
                >
                  <IconExpand size={13} />
                  <span>展卷</span>
                </button>
              </div>
            )}

            <div className="mobile-reader-slot">
              <NovelReader
                snapshot={snapshot}
                blocks={blocks}
                busy={busy}
                isVisible={isPlay && !hideUi}
                isGenerating={session.isGenerating}
                generationStage={session.generationStage}
                typewriterReveal={prefs.typewriterReveal && !prefs.reducedMotion}
                needsModelConfig={
                  session.engineKind === 'real_local_engine' &&
                  !session.builtinModel.available &&
                  !session.modelConfig?.has_api_key
                }
                onOpenModelSettings={() => navigate('settings')}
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
              />
            </div>

            <MobilePlayBar
              snapshot={snapshot}
              draft={session.draft}
              composerMode={session.composerMode}
              busy={busy}
              errorBanner={session.errorBanner}
              focusSeq={session.composerFocusSeq}
              variant={historyExpanded ? 'paper' : 'overlay'}
              onDraftChange={session.updateDraft}
              onModeChange={session.setComposerMode}
              onSend={() => void session.sendInput()}
              onQuickAction={(text) => void session.sendQuickAction(text)}
              onContinue={() => void session.dispatchCommand('continue_narration')}
              onFastForward={(minutes, until) => void session.fastForward(minutes, until)}
              onRegenerate={() => void session.dispatchCommand('regenerate_latest')}
              onStop={() => void session.dispatchCommand('stop_generation')}
              onOpenStatus={() => setStatusOpen(true)}
              onSyncConflict={() => void session.syncAfterConflict()}
              onRetryOperation={() => void session.retryFailedCommand()}
              onOpenModelSettings={() => setSection('settings')}
              onDismissError={() => session.setErrorBanner(null)}
              showQuickPrompts={prefs.developerMode}
            />
          </section>
        </div>
      )}

      <div className={`mobile-page-host ${isPlay ? 'is-hidden-pane' : ''} ${isTitle ? 'is-cover-host' : ''}`}>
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

      {/* Native Thumb-Zone Bottom Navigation Bar (hidden during Play immersion & soft keyboard) */}
      {!isPlay && !keyboardOpen && (
        <nav
          className={`mobile-bottom-nav ${isTitle ? 'is-on-cover' : 'is-on-paper'}`}
          aria-label="底部主导航"
        >
          <button
            type="button"
            className={`mobile-tab-btn ${section === 'title' ? 'is-active' : ''}`}
            onClick={() => navigate('title')}
            aria-current={section === 'title' ? 'page' : undefined}
          >
            <IconScroll size={16} />
            <span>卷首</span>
          </button>
          <button
            type="button"
            className="mobile-tab-btn"
            disabled={!snapshot}
            onClick={() => navigate('play')}
          >
            <IconBookOpen size={16} />
            <span>行记</span>
          </button>
          <button
            type="button"
            className={`mobile-tab-btn ${section === 'archive' ? 'is-active' : ''}`}
            onClick={() => navigate('archive')}
            aria-current={section === 'archive' ? 'page' : undefined}
          >
            <IconArchive size={16} />
            <span>旧卷</span>
          </button>
          <button
            type="button"
            className={`mobile-tab-btn ${section === 'settings' ? 'is-active' : ''}`}
            onClick={() => navigate('settings')}
            aria-current={section === 'settings' ? 'page' : undefined}
          >
            <IconSliders size={16} />
            <span>小笺</span>
          </button>
        </nav>
      )}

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
