import { useEffect, useRef, useState } from 'react';
import type { PlayerSnapshot, RuntimeErrorPayload } from '../contracts/public';
import { IconClock, IconQuestion, IconRefresh, IconSend, IconStop } from '../design/icons';
import { ConflictBanner } from './ConflictBanner';
import './play.css';

interface PlayComposerProps {
  snapshot: PlayerSnapshot;
  draft: string;
  composerMode: 'action' | 'ooc';
  busy: boolean;
  errorBanner: RuntimeErrorPayload | null;
  onDraftChange: (v: string) => void;
  onModeChange: (m: 'action' | 'ooc') => void;
  onSend: () => void;
  onQuickAction: (text: string) => void;
  onContinue: () => void;
  onFastForward?: (minutes: number, until?: string) => void;
  onRegenerate: () => void;
  onStop: () => void;
  onSyncConflict: () => void;
  onRetryOperation: () => void;
  onOpenModelSettings?: () => void;
  onDismissError: () => void;
  onInputFocus?: () => void;
  focusSeq?: number;
  compactReading?: boolean;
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
    return [
      '靠近前头那两个人，细听他们在怕什么',
      '不动声色退出队伍，先去城外找客栈歇脚'
    ];
  }
  if (snapshot.checkpoint_tag === 'S02') {
    return [
      '我来接应你，先说好城外落脚处与脱身路线',
      '问她眼下究竟打算怎么做'
    ];
  }
  return ['隔着门低声问她：往后若有机会，还想回江南吗？'];
}

export function PlayComposer({
  snapshot,
  draft,
  composerMode,
  busy,
  errorBanner,
  onDraftChange,
  onModeChange,
  onSend,
  onQuickAction,
  onContinue,
  onFastForward,
  onRegenerate,
  onStop,
  onSyncConflict,
  onRetryOperation,
  onOpenModelSettings,
  onDismissError,
  onInputFocus,
  focusSeq = 0,
  compactReading = false,
  showQuickPrompts = false
}: PlayComposerProps) {
  const [composing, setComposing] = useState(false);
  const [ffOpen, setFfOpen] = useState(false);
  const [ffUntil, setFfUntil] = useState('');
  const [ffComposing, setFfComposing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const ffWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!ffOpen) return;
    const onDown = (e: MouseEvent) => {
      if (ffWrapRef.current && !ffWrapRef.current.contains(e.target as Node)) {
        setFfOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFfOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [ffOpen]);

  // Smooth auto-growing textarea (compact 36px baseline on mobile phones, 44px on desktop)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const isNarrow = window.innerWidth <= 720;
    const minH = isNarrow ? 36 : 44;
    const maxH = isNarrow ? 108 : 132;
    el.style.height = 'auto';
    el.style.height = `${Math.min(maxH, Math.max(minH, el.scrollHeight))}px`;
  }, [draft]);

  // Focus composer cleanly when caller restores previous input to draft
  useEffect(() => {
    if (focusSeq <= 0) return;
    const el = textareaRef.current;
    if (!el || el.disabled) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [focusSeq]);

  const quickPrompts = showQuickPrompts ? getDevQuickPrompts(snapshot) : [];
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
        return '本轮尚未落笔，请先切回「行动」改写重发，或点击上方「重试本轮」';
      }
      return null;
    }
    if (isIntroBlocked) return '请先在上方点击「开始」或「跳过导语」';
    if (snapshot.needs_specialty_setup) return '请先在上方择定方知宥的一项本事';
    if (snapshot.pending_fate) return '请先在上方完成命运骰掷点';
    if (snapshot.pending_decision && !snapshot.allowed_commands.includes('player_action')) {
      return '请先在上方完成或取消本次检定';
    }
    if (
      (snapshot.turn_phase === 'failed' || snapshot.turn_phase === 'stopped') &&
      !canRewriteFailedTurn
    ) {
      return '本次骰点已锁定，请点击上方「重试本轮」完成结算';
    }
    if (snapshot.ending?.phase === 'finished') {
      return '此卷已终，可前往「旧卷」回溯另开支线';
    }
    return null;
  })();

  const softRecoveryHint =
    composerMode === 'action' && canRewriteFailedTurn && draft.trim().length === 0
      ? '本轮尚未落笔：可直接改写重发，或点击上方「重试本轮」'
      : null;

  const isInputBlocked = Boolean(actionGateHint);

  const submitCustomFastForward = () => {
    const clean = ffUntil.trim();
    if (!clean || !onFastForward || busy) return;
    setFfOpen(false);
    setFfUntil('');
    onFastForward(720, clean);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (composing || e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isInputBlocked && draft.trim().length > 0 && !busy) {
        onSend();
      }
    }
  };

  return (
    <div className="composer-dock">
      <div className="composer-inner">
        <ConflictBanner
          error={errorBanner}
          onSync={onSyncConflict}
          onRetrySameOperation={onRetryOperation}
          onOpenModelSettings={onOpenModelSettings}
          onDismiss={onDismissError}
        />

        {(actionGateHint || softRecoveryHint) && !busy ? (
          <div className="action-gate-bar" role="status">
            <span>{actionGateHint ?? softRecoveryHint}</span>
          </div>
        ) : (
          snapshot.pending_question && (
            <div className="pending-question-bar" role="status">
              <span className="pending-question-dot" aria-hidden="true" />
              <span>{snapshot.pending_question.asker_display_name}正在等你回答</span>
            </div>
          )
        )}

        {!compactReading && !isInputBlocked && quickPrompts.length > 0 && composerMode === 'action' && (
          <div className="quick-prompts-row" aria-label="快捷调试输入">
            {quickPrompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="quick-prompt-chip"
                disabled={busy}
                onClick={() => onQuickAction(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>
        )}

        <div
          className={`composer-box ${composerMode === 'ooc' ? 'is-ooc' : ''} ${isInputBlocked ? 'is-gated' : ''}`}
        >
          <textarea
            ref={textareaRef}
            className="composer-textarea"
            rows={2}
            value={draft}
            disabled={isInputBlocked}
            onChange={(e) => onDraftChange(e.target.value)}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={() => setComposing(false)}
            onKeyDown={handleKeyDown}
            onFocus={onInputFocus}
            placeholder={
              actionGateHint
                ? actionGateHint
                : composerMode === 'ooc'
                  ? '向主持场外发问（不推时间，如：旁人能听见吗 / 规则疑问）…'
                  : snapshot.pending_question
                    ? `回复${snapshot.pending_question.asker_display_name}…`
                    : '写下你想说的话或行动，也可用（括号）向主持确认周遭…'
            }
            aria-label={composerMode === 'ooc' ? '场外发问' : '行动与对白'}
          />

          <div className="composer-toolbar">
            <div className="composer-toolbar-left">
              <div className="segmented-control" role="tablist" aria-label="输入模式">
                <button
                  type="button"
                  role="tab"
                  aria-selected={composerMode === 'action'}
                  className={`segmented-btn ${composerMode === 'action' ? 'is-active' : ''}`}
                  onClick={() => onModeChange('action')}
                >
                  行动
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={composerMode === 'ooc'}
                  className={`segmented-btn ${composerMode === 'ooc' ? 'is-active' : ''}`}
                  onClick={() => onModeChange('ooc')}
                >
                  <span className="segmented-ooc-inner">
                    <IconQuestion size={13} className="hide-on-narrow" />
                    <span>场外</span>
                  </span>
                </button>
              </div>
            </div>

            <div className="composer-toolbar-right">
              {canRegenerate && (
                <button
                  type="button"
                  className="btn btn-subtle composer-tool-btn"
                  disabled={busy}
                  onClick={onRegenerate}
                  title="重生成本轮"
                  aria-label="重生成本轮"
                >
                  <IconRefresh size={14} />
                  <span className="hide-on-narrow">重生成</span>
                </button>
              )}

              {canContinue && !canRewriteFailedTurn && onFastForward && (
                <div className="ff-menu-wrap" ref={ffWrapRef}>
                  <button
                    type="button"
                    className="btn btn-subtle composer-tool-btn"
                    disabled={busy}
                    onClick={() => setFfOpen((o) => !o)}
                    aria-expanded={ffOpen}
                    title="推进时间"
                  >
                    <IconClock size={14} />
                    <span>快进</span>
                  </button>
                  {ffOpen && (
                    <div className="ff-popover" role="menu" aria-label="选择推进时长或目标时点">
                      <div className="ff-preset-row">
                        {FAST_FORWARD_OPTIONS.map((opt) => (
                          <button
                            key={opt.minutes}
                            type="button"
                            role="menuitem"
                            className="ff-popover-item"
                            onClick={() => {
                              setFfOpen(false);
                              onFastForward(opt.minutes);
                            }}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <div className="ff-custom-section">
                        <label htmlFor="desktop-ff-until" className="ff-custom-label">
                          快进到指定时点（可选）
                        </label>
                        <div className="ff-custom-row">
                          <input
                            id="desktop-ff-until"
                            type="text"
                            className="ff-custom-input"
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
                            placeholder="如：城门打开 / 天亮 / 听见她说话"
                          />
                          <button
                            type="button"
                            className="ff-custom-go"
                            disabled={busy || ffUntil.trim().length === 0}
                            onClick={submitCustomFastForward}
                          >
                            前往
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {canContinue && (
                <button
                  type="button"
                  className="btn btn-subtle composer-tool-btn"
                  disabled={busy}
                  onClick={onContinue}
                >
                  继续
                </button>
              )}

              {busy ? (
                <button
                  type="button"
                  className="composer-send-btn"
                  style={{ background: 'var(--cinnabar)' }}
                  onClick={onStop}
                  aria-label="停止"
                >
                  <IconStop size={15} />
                  <span>停止</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="composer-send-btn"
                  disabled={isInputBlocked || draft.trim().length === 0}
                  onClick={onSend}
                  aria-label="发送"
                >
                  <IconSend size={15} />
                  <span>{composerMode === 'ooc' ? '发问' : '发送'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
