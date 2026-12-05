import { useEffect, useRef, useState } from 'react';
import {
  IconArchive,
  IconBookOpen,
  IconClose,
  IconMinus,
  IconMoon,
  IconRestore,
  IconScroll,
  IconSeal,
  IconSidebar,
  IconSliders,
  IconSquare,
  IconStage,
  IconSun,
  IconUserNote
} from '../design/icons';
import { HistoryArchiveView } from '../history/HistoryArchiveView';
import { getDesktopBridge, type DesktopWindowState } from '../platform/desktopWindow';
import { PlayComposer } from '../play/PlayComposer';
import { StatusDrawer } from '../play/StatusDrawer';
import { AudioBar } from '../presentation/AudioBar';
import { CharacterStage } from '../presentation/CharacterStage';
import { NovelReader } from '../reader/NovelReader';
import type { GameSessionController, NavSection } from '../session/useGameSession';
import { SettingsView } from '../settings/SettingsView';
import { TitleView } from './TitleView';
import './shell.css';

interface DesktopShellProps {
  session: GameSessionController;
}

const NAV_ITEMS: Array<{
  key: NavSection;
  label: string;
  icon: typeof IconScroll;
}> = [
  { key: 'title', label: '卷首', icon: IconScroll },
  { key: 'play', label: '行记', icon: IconBookOpen },
  { key: 'archive', label: '旧卷', icon: IconArchive },
  { key: 'settings', label: '小笺', icon: IconSliders }
];

/**
 * PC Wide-Screen Shell:
 * Structural frame inspired by Fantareal PC-HuskarUI (crisp top bar + collapsible left rail + overlays),
 * visual palette from 《翩翩集》, motion & breathing room aligned to mature macOS desktop software.
 */
export function DesktopShell({ session }: DesktopShellProps) {
  const { section, setSection, snapshot, blocks, prefs, updatePrefs, manifest, busy } = session;
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [demoPreviewSprite, setDemoPreviewSprite] = useState<string | null>(null);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [liveStageWidth, setLiveStageWidth] = useState<number | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const stagePaneRef = useRef<HTMLDivElement | null>(null);
  const desktop = getDesktopBridge();
  const [winState, setWinState] = useState<DesktopWindowState>({
    maximized: false,
    alwaysOnTop: false
  });

  useEffect(() => {
    if (!desktop) return;
    void desktop.windowControl.getWindowState().then(setWinState);
    return desktop.windowControl.onWindowStateChange(setWinState);
  }, [desktop]);

  // Clear local expression preview whenever real runtime changes stage asset
  useEffect(() => {
    setDemoPreviewSprite(null);
  }, [snapshot?.active_stage.character_asset_id, snapshot?.campaign_id]);

  // Standard desktop keyboard shortcuts: Ctrl+\ sidebar, Ctrl+1..4 tabs, Ctrl+B stage, Ctrl+I status, Ctrl+T theme
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const target = e.target as HTMLElement | null;
      const inEditable = Boolean(target?.closest('input, textarea, [contenteditable="true"]'));

      if (e.key === '\\') {
        e.preventDefault();
        setRailCollapsed((prev) => !prev);
      } else if (e.key === '1') {
        e.preventDefault();
        setSection('title');
      } else if (e.key === '2' && snapshot) {
        e.preventDefault();
        setSection('play');
      } else if (e.key === '3') {
        e.preventDefault();
        setSection('archive');
      } else if (e.key === '4') {
        e.preventDefault();
        setSection('settings');
      } else if (e.key.toLowerCase() === 'b' && !e.shiftKey && !inEditable && section === 'play') {
        e.preventDefault();
        updatePrefs({ stageVisibleDesktop: !prefs.stageVisibleDesktop });
      } else if (e.key.toLowerCase() === 'i' && !e.shiftKey && !inEditable && section === 'play' && snapshot) {
        e.preventDefault();
        setStatusOpen((prev) => !prev);
      } else if (e.key.toLowerCase() === 't' && !e.shiftKey) {
        if (desktop && !inEditable) {
          e.preventDefault();
          updatePrefs({ theme: prefs.theme === 'paper' ? 'ink' : 'paper' });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [snapshot, section, setSection, desktop, prefs.theme, prefs.stageVisibleDesktop, updatePrefs]);

  // Draggable stage/reader width divider (remembers user preference; double-click resets)
  const handleSplitPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!prefs.stageVisibleDesktop || !splitContainerRef.current || !stagePaneRef.current) return;
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = stagePaneRef.current.getBoundingClientRect().width;
    const maxAllowed = Math.min(
      640,
      Math.max(360, splitContainerRef.current.getBoundingClientRect().width - 420)
    );
    let latestWidth = startWidth;
    setIsDraggingSplit(true);
    setLiveStageWidth(startWidth);

    const onMove = (ev: PointerEvent) => {
      const next = Math.round(Math.max(300, Math.min(maxAllowed, startWidth + (ev.clientX - startX))));
      latestWidth = next;
      setLiveStageWidth(next);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setIsDraggingSplit(false);
      setLiveStageWidth(null);
      updatePrefs({ desktopStageWidthPx: latestWidth });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const effectiveStageWidthPx =
    liveStageWidth ?? (prefs.desktopStageWidthPx > 0 ? prefs.desktopStageWidthPx : null);
  const routeKey = snapshot ? `${snapshot.campaign_id}:${snapshot.branch_id}` : '';
  const isRealEngine = session.engineKind === 'real_local_engine';
  const isLocalApiReady = Boolean(session.modelConfig?.has_api_key);

  return (
    <div className="desktop-shell">
      {/* Crisp translucent macOS / native frameless Top Bar */}
      <header
        className={`desktop-topbar ${desktop ? 'is-electron' : ''}`}
        onDoubleClick={(e) => {
          if (desktop && !(e.target as HTMLElement).closest('button, input, a')) {
            void desktop.windowControl.toggleMaximize();
          }
        }}
      >
        <div className="desktop-topbar-left">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setRailCollapsed((c) => !c)}
            aria-label={railCollapsed ? '展开导航栏' : '收起导航栏'}
            title="收起/展开侧栏（Ctrl+\）"
          >
            <IconSidebar size={18} />
          </button>

          <div className="desktop-brand-mark">
            <IconSeal size={16} />
            <span>雪落无声</span>
          </div>

          {snapshot && (
            <div className="desktop-scene-crumb tabular">
              <strong>{snapshot.scene.location_label}</strong>
              <span>
                {snapshot.scene.lunar_date} · {snapshot.scene.time_of_day}
              </span>
            </div>
          )}
        </div>

        <div className="desktop-topbar-right">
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
          />

          {section === 'play' && snapshot && (
            <button
              type="button"
              className={`icon-btn ${statusOpen ? 'is-active' : ''}`}
              onClick={() => setStatusOpen((o) => !o)}
              aria-label="查看方知宥近况"
              title="近况与本事（Ctrl+I）"
            >
              <IconUserNote size={17} />
            </button>
          )}

          {section === 'play' && (
            <button
              type="button"
              className={`icon-btn ${prefs.stageVisibleDesktop ? 'is-active' : ''}`}
              onClick={() => updatePrefs({ stageVisibleDesktop: !prefs.stageVisibleDesktop })}
              aria-label={prefs.stageVisibleDesktop ? '收起人物戏台' : '展开人物戏台'}
              title={
                prefs.stageVisibleDesktop
                  ? '收起左侧戏台（Ctrl+B）'
                  : '展开左侧人物戏台（Ctrl+B）'
              }
            >
              <IconStage size={18} />
            </button>
          )}

          <button
            type="button"
            className="icon-btn"
            onClick={() => updatePrefs({ theme: prefs.theme === 'paper' ? 'ink' : 'paper' })}
            aria-label={prefs.theme === 'paper' ? '切换寒夜墨卷' : '切换宣纸日卷'}
            title={prefs.theme === 'paper' ? '切换寒夜墨卷' : '切换宣纸日卷'}
          >
            {prefs.theme === 'paper' ? <IconMoon size={17} /> : <IconSun size={17} />}
          </button>

          {desktop && (
            <div className="win-controls-group">
              <button
                type="button"
                className="win-ctrl-btn"
                onClick={() => void desktop.windowControl.minimize()}
                aria-label="最小化"
              >
                <IconMinus size={14} />
              </button>
              <button
                type="button"
                className="win-ctrl-btn"
                onClick={() => void desktop.windowControl.toggleMaximize()}
                aria-label={winState.maximized ? '还原窗口' : '最大化'}
              >
                {winState.maximized ? <IconRestore size={13} /> : <IconSquare size={13} />}
              </button>
              <button
                type="button"
                className="win-ctrl-btn is-close"
                onClick={() => void desktop.windowControl.close()}
                aria-label="关闭窗口"
              >
                <IconClose size={15} />
              </button>
            </div>
          )}
        </div>
      </header>

      <div className="desktop-body">
        {/* Left Collapsible Navigation Rail */}
        <aside
          className={`desktop-rail ${railCollapsed ? 'is-collapsed' : ''}`}
          aria-label="主导航"
        >
          <nav className="desktop-nav-list">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = section === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  className={`desktop-nav-item ${active ? 'is-active' : ''}`}
                  disabled={item.key === 'play' && !snapshot}
                  onClick={() => setSection(item.key)}
                  title={railCollapsed ? item.label : undefined}
                  aria-current={active ? 'page' : undefined}
                >
                  <Icon size={18} />
                  {!railCollapsed && <span>{item.label}</span>}
                </button>
              );
            })}
          </nav>

          <div className="desktop-rail-footer">
            <button
              type="button"
              className="desktop-status-pill"
              style={{ border: 'none', width: '100%', textAlign: 'left' }}
              onClick={() => setSection('settings')}
              title="模型设置"
            >
              <span className={`status-dot ${isRealEngine && isLocalApiReady ? 'is-ready' : ''}`} />
              {!railCollapsed && (
                <span>
                  {!isRealEngine
                    ? '离线演示'
                    : session.builtinModel.active
                      ? session.builtinModel.label || '内置体验'
                      : isLocalApiReady
                        ? session.modelConfig?.model_id || '模型已连接'
                        : '配置模型'}
                </span>
              )}
            </button>
          </div>
        </aside>

        {/* Workspace Canvas — keep all four views mounted to preserve scroll position & zero flicker */}
        <main className="desktop-workspace">
          <div className={`workspace-pane ${section === 'title' ? '' : 'is-hidden-pane'}`}>
            <TitleView session={session} active={section === 'title'} />
          </div>

          <div className={`workspace-pane ${section === 'archive' ? '' : 'is-hidden-pane'}`}>
            <HistoryArchiveView session={session} active={section === 'archive'} />
          </div>

          <div className={`workspace-pane ${section === 'settings' ? '' : 'is-hidden-pane'}`}>
            <SettingsView session={session} active={section === 'settings'} />
          </div>

          {snapshot && (
            <div
              ref={splitContainerRef}
              className={`desktop-play-split ${section === 'play' ? '' : 'is-hidden-pane'}`}
            >
              <div
                ref={stagePaneRef}
                className={`desktop-stage-pane ${prefs.stageVisibleDesktop ? '' : 'is-hidden'} ${isDraggingSplit ? 'is-resizing' : ''}`}
                style={
                  prefs.stageVisibleDesktop && effectiveStageWidthPx
                    ? { width: `${effectiveStageWidthPx}px`, maxWidth: 'none' }
                    : undefined
                }
              >
                <CharacterStage
                  manifest={manifest}
                  stage={snapshot.active_stage}
                  scene={snapshot.scene}
                  routeKey={routeKey}
                  mode="desktop"
                  reducedMotion={prefs.reducedMotion || section !== 'play'}
                  demoPreviewSpriteId={demoPreviewSprite}
                  onDemoPreviewSprite={setDemoPreviewSprite}
                  showExpressionPreviewStrip={
                    prefs.developerMode && snapshot.checkpoint_tag === 'S02'
                  }
                />
              </div>

              {prefs.stageVisibleDesktop && (
                <div
                  className={`desktop-split-handle ${isDraggingSplit ? 'is-dragging' : ''}`}
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="拖拽调整戏台与书卷宽度（双击恢复默认）"
                  title="拖拽调整戏台宽度 · 双击还原"
                  onPointerDown={handleSplitPointerDown}
                  onDoubleClick={() => updatePrefs({ desktopStageWidthPx: 0 })}
                />
              )}

              <div className="desktop-reader-pane">
                <NovelReader
                  snapshot={snapshot}
                  blocks={blocks}
                  busy={busy}
                  isVisible={section === 'play'}
                  isGenerating={session.isGenerating}
                  generationStage={session.generationStage}
                  typewriterReveal={prefs.typewriterReveal && !prefs.reducedMotion}
                  needsModelConfig={isRealEngine && !isLocalApiReady}
                  onOpenModelSettings={() => setSection('settings')}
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
                  onFastForward={(minutes, until) => void session.fastForward(minutes, until)}
                  onRegenerate={() => void session.dispatchCommand('regenerate_latest')}
                  onStop={() => void session.dispatchCommand('stop_generation')}
                  onSyncConflict={() => void session.syncAfterConflict()}
                  onRetryOperation={() => void session.retryFailedCommand()}
                  onOpenModelSettings={() => setSection('settings')}
                  onDismissError={() => session.setErrorBanner(null)}
                  showQuickPrompts={prefs.developerMode}
                />
              </div>
            </div>
          )}
        </main>
      </div>

      <StatusDrawer
        open={statusOpen}
        snapshot={snapshot}
        onClose={() => setStatusOpen(false)}
        onOpenArchive={() => setSection('archive')}
      />
    </div>
  );
}
