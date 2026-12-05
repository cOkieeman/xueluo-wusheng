import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  CandidateSummary,
  GenerationStage,
  PendingDecision,
  PlayerSnapshot,
  SpecialtyKey,
  StoryBlock
} from '../contracts/public';
import { IconChevronDown, IconEdit, IconRefresh, IconSeal } from '../design/icons';
import type { PendingUserInput } from '../session/useGameSession';
import { CheckSlip } from './CheckSlip';
import { FateSlip } from './FateSlip';
import { InkThinkingStrip } from './InkThinkingStrip';
import { SpecialtyPicker } from './SpecialtyPicker';
import { StoryBlockRow, type TurnActionContext } from './StoryBlockRow';
import './reader.css';

const ENDING_OUTCOME_LABEL: Record<string, string> = {
  BE: '终章 · 悲剧结局',
  NE: '终章 · 常途结局',
  HE: '终章 · 圆满结局',
  PE: '终章 · 圆满真局',
  UNNAMED: '终章 · 未命名结局',
  OTHER: '终章'
};

const ENDING_PHASE_LABEL: Record<string, string> = {
  announced: '结局已落',
  reconciliation: '余话待答',
  afterword: '后记',
  finished: '全卷终'
};

interface NovelReaderProps {
  snapshot: PlayerSnapshot;
  blocks: StoryBlock[];
  busy: boolean;
  isVisible?: boolean;
  isGenerating?: boolean;
  generationStage?: GenerationStage | null;
  typewriterReveal?: boolean;
  needsModelConfig?: boolean;
  onOpenModelSettings?: () => void;
  pendingUserInput?: PendingUserInput | null;
  onConfirmIntro: () => void;
  onSkipIntro: () => void;
  onSelectSpecialty: (key: SpecialtyKey) => void;
  onConfirmGmRoll: () => void;
  onChooseSelfRoll?: () => void;
  onSubmitPlayerRoll: (rawRoll: number) => void;
  onCancelDecision: () => void;
  onAdoptCandidate: (candidateId: string) => void;
  onStopGeneration?: () => void;
  onRetryTurn?: () => void;
  onRestoreInput?: () => void;
  onCopyText?: (text: string) => void;
  onBacktrackTurn?: (turnId: string) => void;
  onReviseTurn?: (turnId: string, text: string) => Promise<boolean>;
  onEditFactTurn?: (turnId: string, text: string) => Promise<boolean>;
  onReadingBlockChange?: (blockId: string) => void;
  onUserScrollDirection?: (scrollingUp: boolean) => void;
}

export function NovelReader({
  snapshot,
  blocks,
  busy,
  isVisible = true,
  isGenerating = false,
  generationStage = null,
  typewriterReveal = false,
  needsModelConfig = false,
  onOpenModelSettings,
  pendingUserInput = null,
  onConfirmIntro,
  onSkipIntro,
  onSelectSpecialty,
  onConfirmGmRoll,
  onChooseSelfRoll,
  onSubmitPlayerRoll,
  onCancelDecision,
  onAdoptCandidate,
  onStopGeneration,
  onRetryTurn,
  onRestoreInput,
  onCopyText,
  onBacktrackTurn,
  onReviseTurn,
  onEditFactTurn,
  onReadingBlockChange,
  onUserScrollDirection
}: NovelReaderProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const savedScrollTopRef = useRef(0);
  const wasAtBottomRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const prevClientHeightRef = useRef(0);
  const wasVisibleRef = useRef(isVisible);
  const initializedRouteRef = useRef<string | null>(null);
  const prevTailSigRef = useRef<string>('');
  const programmaticScrollRef = useRef(false);
  const cursorSaveTimerRef = useRef<number | null>(null);
  const seenTurnsRouteRef = useRef<string | null>(null);
  const seenTurnIdsRef = useRef<Set<string>>(new Set());
  const [freshTurnId, setFreshTurnId] = useState<string | null>(null);
  const [isReadingHistory, setIsReadingHistory] = useState(false);

  const showThinking = isGenerating || Boolean(pendingUserInput);
  const routeKey = `${snapshot.campaign_id}:${snapshot.branch_id}`;
  const lastBlockId = blocks[blocks.length - 1]?.block_id ?? '';
  const tailSig = [
    lastBlockId,
    snapshot.pending_decision?.decision_id ?? '',
    snapshot.pending_fate?.decision_id ?? '',
    snapshot.needs_specialty_setup ? 'spec' : '',
    showThinking ? 'think' : ''
  ].join('|');

  // Identify genuinely newly-arrived turns on the active route for subtle ink-reveal
  useEffect(() => {
    if (seenTurnsRouteRef.current !== routeKey) {
      seenTurnsRouteRef.current = routeKey;
      seenTurnIdsRef.current = new Set(blocks.map((b) => b.turn_id));
      setFreshTurnId(null);
      return;
    }
    let newest: string | null = null;
    for (const b of blocks) {
      if (!seenTurnIdsRef.current.has(b.turn_id)) {
        seenTurnIdsRef.current.add(b.turn_id);
        newest = b.turn_id;
      }
    }
    if (newest) {
      setFreshTurnId(newest);
      const timer = window.setTimeout(() => {
        setFreshTurnId((cur) => (cur === newest ? null : cur));
      }, typewriterReveal ? 3400 : 420);
      return () => window.clearTimeout(timer);
    }
  }, [routeKey, blocks, typewriterReveal]);

  // Precompute inline turn action anchors (attached to the last prose/dialogue/player block of each turn)
  const turnActionByBlockId = useMemo(() => {
    const map = new Map<string, TurnActionContext>();
    const grouped = new Map<
      string,
      { lastBlockId: string; copyParts: string[]; firstEditableText: string }
    >();

    for (const b of blocks) {
      if (
        b.kind === 'narration' ||
        b.kind === 'dialogue' ||
        b.kind === 'player_action'
      ) {
        const line =
          b.kind === 'dialogue' && b.speaker
            ? `${b.speaker.display_name}：${b.text}`
            : b.kind === 'player_action'
              ? `方知宥：${b.text}`
              : b.text;
        const existing = grouped.get(b.turn_id);
        if (!existing) {
          grouped.set(b.turn_id, {
            lastBlockId: b.block_id,
            copyParts: [line],
            firstEditableText: b.text
          });
        } else {
          existing.lastBlockId = b.block_id;
          existing.copyParts.push(line);
        }
      }
    }

    for (const [turnId, info] of grouped.entries()) {
      map.set(info.lastBlockId, {
        turnId,
        copyText: info.copyParts.join('\n'),
        editSeedText: info.firstEditableText
      });
    }
    return map;
  }, [blocks]);

  // 1. Instant, zero-animation scroll positioning on campaign/branch switch OR returning to Play tab
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const routeChanged = initializedRouteRef.current !== routeKey;
    const justBecameVisible = isVisible && !wasVisibleRef.current;
    wasVisibleRef.current = isVisible;

    if (!isVisible) return;

    if (routeChanged) {
      initializedRouteRef.current = routeKey;
      prevTailSigRef.current = tailSig;
      programmaticScrollRef.current = true;

      const cursorBlockId = snapshot.reading_cursor?.block_id;
      const isMidHistoryCursor =
        Boolean(cursorBlockId) &&
        cursorBlockId !== lastBlockId &&
        blocks.some((b) => b.block_id === cursorBlockId);

      if (isMidHistoryCursor && cursorBlockId) {
        const target = el.querySelector<HTMLElement>(
          `[data-block-id="${CSS.escape(cursorBlockId)}"]`
        );
        if (target) {
          el.scrollTop = Math.max(0, target.offsetTop - Math.round(el.clientHeight * 0.25));
        } else {
          el.scrollTop = el.scrollHeight;
        }
      } else {
        el.scrollTop = el.scrollHeight;
      }

      savedScrollTopRef.current = el.scrollTop;
      lastScrollTopRef.current = el.scrollTop;
      prevClientHeightRef.current = el.clientHeight;
      const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
      wasAtBottomRef.current = dist <= 24;
      setIsReadingHistory(dist > 140);
      window.requestAnimationFrame(() => {
        programmaticScrollRef.current = false;
      });
      return;
    }

    // Returning to Play tab from another tab / Gaze mode: restore EXACT position instantly with ZERO sweep!
    if (justBecameVisible) {
      programmaticScrollRef.current = true;
      el.scrollTop = wasAtBottomRef.current ? el.scrollHeight : savedScrollTopRef.current;
      savedScrollTopRef.current = el.scrollTop;
      lastScrollTopRef.current = el.scrollTop;
      prevClientHeightRef.current = el.clientHeight;
      prevTailSigRef.current = tailSig;
      const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
      wasAtBottomRef.current = dist <= 24;
      setIsReadingHistory(dist > 140);
      window.requestAnimationFrame(() => {
        programmaticScrollRef.current = false;
      });
    }
  }, [isVisible, routeKey, lastBlockId, blocks.length, snapshot.reading_cursor?.block_id, tailSig]);

  // 2. Gentle follow-scroll ONLY when genuinely new content arrives on the SAME visible route & user is at bottom
  useEffect(() => {
    if (!isVisible || initializedRouteRef.current !== routeKey) return;
    if (prevTailSigRef.current === tailSig) return;
    prevTailSigRef.current = tailSig;

    if (!isReadingHistory) {
      const el = viewportRef.current;
      if (!el) return;
      programmaticScrollRef.current = true;
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      window.setTimeout(() => {
        if (viewportRef.current) {
          savedScrollTopRef.current = viewportRef.current.scrollTop;
          lastScrollTopRef.current = viewportRef.current.scrollTop;
        }
        programmaticScrollRef.current = false;
      }, 360);
    }
  }, [tailSig, isVisible, isReadingHistory, routeKey]);

  // 3. Keep the latest dialogue pinned when the reader viewport resizes (e.g. Android soft keyboard open/close,
  // composer growing 1->3 lines, or expanding/collapsing history sheet) if the player was already at the bottom.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    prevClientHeightRef.current = el.clientHeight;
    const ro = new ResizeObserver(() => {
      const nextH = el.clientHeight;
      const prevH = prevClientHeightRef.current;
      if (nextH <= 0 || nextH === prevH) return;
      prevClientHeightRef.current = nextH;
      if (isVisible && wasAtBottomRef.current) {
        programmaticScrollRef.current = true;
        el.scrollTop = el.scrollHeight;
        savedScrollTopRef.current = el.scrollTop;
        lastScrollTopRef.current = el.scrollTop;
        setIsReadingHistory(false);
        window.requestAnimationFrame(() => {
          programmaticScrollRef.current = false;
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [isVisible]);

  useEffect(() => {
    return () => {
      if (cursorSaveTimerRef.current !== null) {
        window.clearTimeout(cursorSaveTimerRef.current);
      }
    };
  }, []);

  const scheduleCursorSave = () => {
    if (!onReadingBlockChange) return;
    if (cursorSaveTimerRef.current !== null) {
      window.clearTimeout(cursorSaveTimerRef.current);
    }
    cursorSaveTimerRef.current = window.setTimeout(() => {
      const el = viewportRef.current;
      if (!el || !isVisible) return;
      const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (dist < 80 && lastBlockId) {
        onReadingBlockChange(lastBlockId);
        return;
      }
      const nodes = el.querySelectorAll<HTMLElement>('[data-block-id]');
      const viewBottom = el.scrollTop + el.clientHeight * 0.65;
      let chosen: string | null = null;
      for (const node of nodes) {
        if (node.offsetTop <= viewBottom) {
          chosen = node.getAttribute('data-block-id');
        } else {
          break;
        }
      }
      if (chosen) onReadingBlockChange(chosen);
    }, 450);
  };

  const handleScroll = () => {
    const el = viewportRef.current;
    if (!el || !isVisible) return;

    // Guard against container-resize scroll events (e.g. soft keyboard shrinking the reader)
    // falsely marking the player as scrolled up into history.
    if (prevClientHeightRef.current > 0 && el.clientHeight !== prevClientHeightRef.current) {
      prevClientHeightRef.current = el.clientHeight;
      if (wasAtBottomRef.current) {
        programmaticScrollRef.current = true;
        el.scrollTop = el.scrollHeight;
        savedScrollTopRef.current = el.scrollTop;
        lastScrollTopRef.current = el.scrollTop;
        setIsReadingHistory(false);
        window.requestAnimationFrame(() => {
          programmaticScrollRef.current = false;
        });
        return;
      }
    }

    savedScrollTopRef.current = el.scrollTop;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    wasAtBottomRef.current = distanceToBottom <= 24;
    setIsReadingHistory(distanceToBottom > 140);

    if (programmaticScrollRef.current) {
      lastScrollTopRef.current = el.scrollTop;
      return;
    }

    const delta = el.scrollTop - lastScrollTopRef.current;
    if (Math.abs(delta) > 22 && onUserScrollDirection) {
      onUserScrollDirection(delta < 0 && el.scrollTop > 40);
      lastScrollTopRef.current = el.scrollTop;
    }
    scheduleCursorSave();
  };

  const jumpToLatest = () => {
    setIsReadingHistory(false);
    programmaticScrollRef.current = true;
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    window.setTimeout(() => {
      if (viewportRef.current) {
        savedScrollTopRef.current = viewportRef.current.scrollTop;
        lastScrollTopRef.current = viewportRef.current.scrollTop;
      }
      programmaticScrollRef.current = false;
    }, 360);
  };

  const handleCopyTurn = useCallback(
    (text: string) => {
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(text).catch(() => undefined);
      }
      onCopyText?.(text);
    },
    [onCopyText]
  );

  const isIntroMode =
    snapshot.intro_pending !== undefined
      ? snapshot.intro_pending
      : blocks.length > 0 &&
        blocks.every(
          (b) => b.kind === 'intro_fixed' || b.kind === 'ooc_question' || b.kind === 'ooc_answer'
        );

  const pendingDecision: PendingDecision | null = snapshot.pending_decision;
  const candidates: CandidateSummary[] = snapshot.latest_candidates ?? [];
  const tailBlock = blocks[blocks.length - 1];
  const pendingAlreadyInBlocks =
    Boolean(pendingUserInput) &&
    Boolean(tailBlock) &&
    (tailBlock.kind === 'player_action' || tailBlock.kind === 'ooc_question') &&
    tailBlock.text.trim() === pendingUserInput?.text.trim();
  const showTurnRecovery =
    !showThinking && (snapshot.turn_phase === 'failed' || snapshot.turn_phase === 'stopped');

  return (
    <div
      ref={viewportRef}
      className="reader-viewport mac-scroll"
      onScroll={handleScroll}
      aria-label="正文阅读流"
    >
      <div className="reader-column">
        {blocks.map((block, index) => (
          <StoryBlockRow
            key={block.block_id}
            block={block}
            isFirstIntro={index === 0}
            isFresh={freshTurnId !== null && block.turn_id === freshTurnId}
            typewriterReveal={typewriterReveal}
            busy={busy}
            turnAction={
              !isIntroMode && !showThinking
                ? (turnActionByBlockId.get(block.block_id) ?? null)
                : null
            }
            onCopyTurn={handleCopyTurn}
            onBacktrackTurn={onBacktrackTurn}
            onReviseTurn={onReviseTurn}
            onEditFactTurn={onEditFactTurn}
          />
        ))}

        {/* Optimistic player beat while real LLM turn is generating */}
        {pendingUserInput && !pendingAlreadyInBlocks && (
          pendingUserInput.mode === 'ooc' ? (
            <div className="story-ooc-block">
              <span className="story-ooc-tag">场外提问 · 不推时间</span>
              <div>{pendingUserInput.text}</div>
            </div>
          ) : (
            <div className="story-player-beat">
              <span className="story-player-label">方知宥</span>
              <p className="story-player-text">{pendingUserInput.text}</p>
            </div>
          )
        )}

        {/* Self-contained Ink-Thinking Indicator (timer isolated from reader blocks) */}
        {showThinking && (
          <InkThinkingStrip
            startedAt={pendingUserInput?.startedAt}
            stage={generationStage}
            onStopGeneration={onStopGeneration}
          />
        )}

        {/* Zero-barrier onboarding card when using local engine without an API key or built-in model */}
        {needsModelConfig && !showThinking && onOpenModelSettings && (
          <div className="turn-recovery-bar" role="note">
            <span>尚未配置大模型接口，配置后即可本地直连开玩。</span>
            <div className="turn-recovery-actions">
              <button
                type="button"
                className="btn btn-primary"
                style={{ minHeight: 30, padding: '0 12px', fontSize: 12.5 }}
                onClick={onOpenModelSettings}
              >
                前往小笺配置
              </button>
            </div>
          </div>
        )}

        {/* Inline recovery bar when a real LLM turn failed or was stopped */}
        {showTurnRecovery && (onRetryTurn || onRestoreInput) && (
          <div className="turn-recovery-bar" role="status">
            <span>
              {snapshot.turn_phase === 'stopped' ? '本轮生成已中止' : '本轮未能完成落笔'}
            </span>
            <div className="turn-recovery-actions">
              {onRestoreInput && snapshot.allowed_commands.includes('player_action') && (
                <button
                  type="button"
                  className="btn btn-subtle"
                  style={{ minHeight: 30, padding: '0 10px', fontSize: 12.5 }}
                  disabled={busy}
                  onClick={onRestoreInput}
                >
                  <IconEdit size={13} />
                  <span>改写重发</span>
                </button>
              )}
              {onRetryTurn && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ minHeight: 30, padding: '0 12px', fontSize: 12.5 }}
                  disabled={busy}
                  onClick={onRetryTurn}
                >
                  <IconRefresh size={13} />
                  <span>重试本轮</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Intro confirm actions */}
        {isIntroMode && (
          <div className="intro-action-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={onConfirmIntro}
            >
              开始
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={onSkipIntro}>
              跳过导语
            </button>
          </div>
        )}

        {/* First-check Specialty Picker (§0.3) */}
        {snapshot.needs_specialty_setup && (
          <SpecialtyPicker
            disabled={busy}
            onSelect={onSelectSpecialty}
            onCancel={onCancelDecision}
          />
        )}

        {/* Interactive Check Confirmation Slip (only shown after specialty setup if needed) */}
        {!snapshot.needs_specialty_setup && pendingDecision && (
          <CheckSlip
            decision={pendingDecision}
            interactive={true}
            disabled={busy}
            onConfirmGmRoll={onConfirmGmRoll}
            onChooseSelfRoll={onChooseSelfRoll}
            onSubmitPlayerRoll={onSubmitPlayerRoll}
            onCancel={onCancelDecision}
          />
        )}

        {/* Interactive Fate Dice Slip ("这一下，看运气。") */}
        {!snapshot.needs_specialty_setup && !pendingDecision && snapshot.pending_fate && (
          <FateSlip
            fate={snapshot.pending_fate}
            disabled={busy}
            onConfirmGmRoll={onConfirmGmRoll}
            onChooseSelfRoll={onChooseSelfRoll}
            onSubmitPlayerRoll={onSubmitPlayerRoll}
          />
        )}

        {/* Classical Ending Seal when campaign reaches an ending */}
        {snapshot.ending && (
          <div className="ending-seal-banner" role="status">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <IconSeal size={15} />
              <strong>{ENDING_OUTCOME_LABEL[snapshot.ending.outcome] ?? '终章'}</strong>
            </span>
            <span className="ending-seal-phase">
              {ENDING_PHASE_LABEL[snapshot.ending.phase] ?? ''}
            </span>
          </div>
        )}

        {/* Latest-turn candidate switcher (R10) */}
        {candidates.length > 1 && (
          <div className="candidate-bar" aria-label="候选版本">
            <span>候选版本（共 {candidates.length} 稿）</span>
            <div className="candidate-pills">
              {candidates.map((cand, idx) => (
                <button
                  key={cand.candidate_id}
                  type="button"
                  className={`candidate-pill ${cand.is_adopted ? 'is-active' : ''}`}
                  disabled={busy || cand.is_adopted}
                  onClick={() => onAdoptCandidate(cand.candidate_id)}
                >
                  版本 {idx + 1}
                </button>
              ))}
            </div>
          </div>
        )}

        {isReadingHistory && (
          <button type="button" className="reader-jump-latest" onClick={jumpToLatest}>
            <IconChevronDown size={14} />
            <span>回到当前段落</span>
          </button>
        )}

        <div ref={endRef} style={{ height: 4 }} />
      </div>
    </div>
  );
}
