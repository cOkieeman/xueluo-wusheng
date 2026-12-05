import { useEffect, useRef, useState } from 'react';
import type { PlayerSnapshot, RuntimeErrorPayload } from '../contracts/public';
import {
  IconBookOpen,
  IconClock,
  IconClose,
  IconPlus,
  IconQuestion,
  IconRefresh,
  IconSend,
  IconStop,
  IconUserNote
} from '../design/icons';
import { ConflictBanner } from './ConflictBanner';
import { dismissKeyboard, triggerHaptic } from '../platform/bridge';
import './play.css';

interface MobilePlayBarProps {
  snapshot: PlayerSnapshot;
  draft: string;
  composerMode: 'action' | 'ooc';
  busy: boolean;
  errorBanner: RuntimeErrorPayload | null;
  focusSeq?: number;
  variant?: 'overlay' | 'paper';
  onDraftChange: (v: string) => void;
  onModeChange: (m: 'action' | 'ooc') => void;
  onSend: () => void;
  onQuickAction: (text: string) => void;
  onContinue: () => void;
  onFastForward: (minutes: number, until?: string) => void;
  onRegenerate: () => void;
  onStop: () => void;
  onOpenStatus: () => void;
  onSyncConflict: () => void;
  onRetryOperation: () => void;
  onOpenModelSettings: () => void;
  onDismissError: () => void;
  showQuickPrompts?: boolean;
}

const FAST_FORWARD_OPTIONS = [
  { minutes: 60, label: '半个时辰' },
  { minutes: 240, label: '两个时辰' },
  { minutes: 720, label: '至次日' }
];

function getDevQuickPrompts(snapshot: PlayerSnapshot): string[] {
  if (snapshot.pending_decision || snapshot.needs_specialty_setup) return [];
  if (snapshot.checkpoint_tag === 'S01') {
    return ['靠近前头那两个人，细听他们在怕什么', '不动声色退出队伍，先去城外找客栈歇脚'];
  }
  if (snapshot.checkpoint_tag === 'S02') {
    return ['我来接应你，先说好城外落脚处与脱身路线', '问她眼下究竟打算怎么做'];
  }
  return ['隔着门低声问她：往后若有机会，还想回江南吗？'];
}

/**
 * Native Mobile Game Bottom Play Bar:
 * Single-row `[ + ] [ Input ] [ Send/Stop ]` dock that saves vertical space for
 * full-bleed character expressions, with an expandable `+` drawer for secondary actions.
 */
export function MobilePlayBar({
  snapshot,
  draft,
  composerMode,
  busy,
  errorBanner,
  focusSeq = 0,
  variant = 'overlay',
  onDraftChange,
  onModeChange,
  onSend,
  onQuickAction,
  onContinue,
  onFastForward,
  onRegenerate,
  onStop,
  onOpenStatus,
  onSyncConflict,
  onRetryOperation,
  onOpenModelSettings,
  onDismissError,
  showQuickPrompts = false
}: MobilePlayBarProps) {
  const [composing, setComposing] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [ffExpanded, setFfExpanded] = useState(false);
  const [ffUntil, setFfUntil] = useState('');
  const [ffComposing, setFfComposing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(84, Math.max(32, el.scrollHeight))}px`;
  }, [draft]);

  useEffect(() => {
    if (focusSeq <= 0) return;
    const el = textareaRef.current;
    if (!el || el.disabled) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [focusSeq]);

  // Close tools popover when clicking outside
  useEffect(() => {
    if (!toolsOpen) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
        setFfExpanded(false);
      }
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [toolsOpen]);

  const isIntroBlocked =
    Boolean(snapshot.intro_pending) || snapshot.allowed_commands.includes('confirm_intro');
  const canContinue =
    snapshot.response_point !== 'npc_question_pending' &&
    snapshot.response_point !== 'decision_confirmation' &&
    snapshot.response_point !== 'ended_or_epilogue' &&
    !snapshot.pending_fate &&
    !snapshot.needs_specialty_setup &&
    !isIntroBlocked;
  const canRegenerate =
    (snapshot.latest_candidates?.length ?? 0) > 0 ||
    snapshot.allowed_commands.includes('regenerate_latest');

  const canRewriteFailedTurn =
    (snapshot.turn_phase === 'failed' || snapshot.turn_phase === 'stopped') &&
    snapshot.allowed_commands.includes('player_action');

  const actionGateHint = (() => {
    if (composerMode !== 'action') {
      if (
        (snapshot.turn_phase === 'failed' || snapshot.turn_phase === 'stopped') &&
        !snapshot.allowed_commands.includes('ooc_question')
      ) {
        return '本轮未落笔，请先切回行动改写重发或点「重试本轮」';
      }
      return null;
    }
    if (isIntroBlocked) return '请先在上方点击「开始」或「跳过导语」';
    if (snapshot.needs_specialty_setup) return '请先在上方择定一项本事';
    if (snapshot.pending_fate) return '请先在上方完成命运骰掷点';
    if (snapshot.pending_decision && !snapshot.allowed_commands.includes('player_action')) {
      return '请先在上方完成或取消检定';
    }
    if (
      (snapshot.turn_phase === 'failed' || snapshot.turn_phase === 'stopped') &&
      !canRewriteFailedTurn
    ) {
      return '本次骰点已锁定，请点击上方「重试本轮」';
    }
    if (snapshot.ending?.phase === 'finished') {
      return '此卷已终，可前往「旧卷」回溯另开支线';
    }
    return null;
  })();

  const softRecoveryHint =
    composerMode === 'action' && canRewriteFailedTurn && draft.trim().length === 0
      ? '本轮未落笔：可直接改写重发，或点上方「重试本轮」'
      : null;

  const isInputBlocked = Boolean(actionGateHint);
  const quickPrompts = showQuickPrompts ? getDevQuickPrompts(snapshot) : [];

  const submitCustomFastForward = () => {
    const clean = ffUntil.trim();
    if (!clean || busy) return;
    setToolsOpen(false);
    setFfExpanded(false);
    setFfUntil('');
    dismissKeyboard();
    onFastForward(720, clean);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (composing || e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isInputBlocked && draft.trim().length > 0 && !busy) {
        onSend();
        dismissKeyboard();
      }
    }
  };

  return (
    <div ref={wrapRef} className={`mobile-play-bar is-${variant}`}>
      <ConflictBanner
        error={errorBanner}
        onSync={onSyncConflict}
        onRetrySameOperation={onRetryOperation}
        onOpenModelSettings={onOpenModelSettings}
        onDismiss={onDismissError}
      />

      {/* Only show gate hints when action is blocked or failed turn awaits retry/edit */}
      {(actionGateHint || softRecoveryHint) && !busy && (
        <div className="mobile-bar-notice is-gate" role="status">
          <span>{actionGateHint ?? softRecoveryHint}</span>
        </div>
      )}

      {/* Optional developer quick prompts (only when Developer Mode enabled) */}
      {quickPrompts.length > 0 && !isInputBlocked && composerMode === 'action' && (
        <div className="mobile-quick-strip">
          {quickPrompts.map((p) => (
            <button
              key={p}
              type="button"
              className="mobile-quick-chip"
              disabled={busy}
              onClick={() => onQuickAction(p)}
            >
              {p}
            </button>
          ))}
        </div>
      )}

      {/* Expandable `+` Action Panel */}
      {toolsOpen && (
        <div className="mobile-tools-panel" role="menu" aria-label="更多操作">
          <div className="mobile-tools-grid">
            <button
              type="button"
              className={`mobile-tool-tile ${composerMode === 'ooc' ? 'is-active' : ''}`}
              onClick={() => {
                onModeChange(composerMode === 'ooc' ? 'action' : 'ooc');
                setToolsOpen(false);
                setFfExpanded(false);
              }}
            >
              <IconQuestion size={17} />
              <span>{composerMode === 'ooc' ? '切回行动' : '场外发问'}</span>
            </button>

            <button
              type="button"
              className="mobile-tool-tile"
              disabled={busy || !canContinue}
              onClick={() => {
                setToolsOpen(false);
                setFfExpanded(false);
                onContinue();
              }}
            >
              <IconBookOpen size={17} />
              <span>继续推进</span>
            </button>

            <button
              type="button"
              className={`mobile-tool-tile ${ffExpanded ? 'is-active' : ''}`}
              disabled={busy || !canContinue || canRewriteFailedTurn}
              onClick={() => setFfExpanded((v) => !v)}
            >
              <IconClock size={17} />
              <span>推进时间</span>
            </button>

            <button
              type="button"
              className="mobile-tool-tile"
              disabled={busy || !canRegenerate}
              onClick={() => {
                setToolsOpen(false);
                setFfExpanded(false);
                onRegenerate();
              }}
            >
              <IconRefresh size={17} />
              <span>重生成</span>
            </button>

            <button
              type="button"
              className="mobile-tool-tile"
              onClick={() => {
                setToolsOpen(false);
                setFfExpanded(false);
                onOpenStatus();
              }}
            >
              <IconUserNote size={17} />
              <span>方知宥近况</span>
            </button>
          </div>

          {ffExpanded && canContinue && !canRewriteFailedTurn && (
            <div className="mobile-ff-wrap">
              <div className="mobile-ff-row">
                {FAST_FORWARD_OPTIONS.map((opt) => (
                  <button
                    key={opt.minutes}
                    type="button"
                    className="mobile-ff-chip"
                    disabled={busy}
                    onClick={() => {
                      setToolsOpen(false);
                      setFfExpanded(false);
                      onFastForward(opt.minutes);
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="mobile-ff-custom">
                <input
                  type="text"
                  className="mobile-ff-custom-input"
                  value={ffUntil}
                  maxLength={80}
                  onChange={(e) => setFfUntil(e.target.value)}
                  onCompositionStart={() => setFfComposing(true)}
                  onCompositionEnd={() => setFfComposing(false)}
                  onKeyDown={(e) => {
                    if (ffComposing || e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      submitCustomFastForward();
                    }
                  }}
                  placeholder="快进到… 如：城门打开 / 天亮"
                  aria-label="自定义快进目标时点"
                />
                <button
                  type="button"
                  className="mobile-ff-custom-go"
                  disabled={busy || ffUntil.trim().length === 0}
                  onClick={submitCustomFastForward}
                >
                  前往
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sleek single-row mobile game dock */}
      <div
        className={`mobile-bar-row ${composerMode === 'ooc' ? 'is-ooc' : ''} ${
          snapshot.pending_question && !isInputBlocked && composerMode === 'action' ? 'is-awaiting' : ''
        } ${isInputBlocked ? 'is-gated' : ''}`}
      >
        <button
          type="button"
          className={`mobile-bar-plus ${toolsOpen ? 'is-open' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            triggerHaptic('light');
            if (!toolsOpen) dismissKeyboard();
            setToolsOpen((v) => !v);
            setFfExpanded(false);
          }}
          aria-expanded={toolsOpen}
          aria-label="更多操作"
        >
          {toolsOpen ? <IconClose size={17} /> : <IconPlus size={18} />}
        </button>

        {snapshot.pending_question && !isInputBlocked && composerMode === 'action' && (
          <span
            className="mobile-awaiting-dot"
            title={`${snapshot.pending_question.asker_display_name}正在等你回答`}
            aria-label={`${snapshot.pending_question.asker_display_name}正在等你回答`}
          />
        )}

        {composerMode === 'ooc' && (
          <button
            type="button"
            className="mobile-ooc-badge"
            onClick={() => onModeChange('action')}
            title="点击切回行动模式"
          >
            场外
          </button>
        )}

        <textarea
          ref={textareaRef}
          className="mobile-bar-input"
          rows={1}
          value={draft}
          disabled={isInputBlocked}
          onChange={(e) => onDraftChange(e.target.value)}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            setToolsOpen(false);
            setFfExpanded(false);
          }}
          placeholder={
            actionGateHint
              ? actionGateHint
              : composerMode === 'ooc'
                ? '向主持场外发问（不推时间）…'
                : snapshot.pending_question
                  ? `回复${snapshot.pending_question.asker_display_name}…`
                  : '写下言行，或（括号问环境）…'
          }
          aria-label={composerMode === 'ooc' ? '场外发问' : '行动与对白'}
        />

        {busy ? (
          <button
            type="button"
            className="mobile-bar-send is-stop"
            onClick={onStop}
            aria-label="停止生成"
          >
            <IconStop size={15} />
          </button>
        ) : (
          <button
            type="button"
            className="mobile-bar-send"
            disabled={isInputBlocked || draft.trim().length === 0}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              triggerHaptic('light');
              onSend();
              dismissKeyboard();
            }}
            aria-label={composerMode === 'ooc' ? '发送场外提问' : '发送行动'}
          >
            <IconSend size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
