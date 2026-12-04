import { memo, useEffect, useState } from 'react';
import type { StoryBlock } from '../contracts/public';
import { IconCheck, IconCopy, IconEdit, IconHistoryBack } from '../design/icons';
import { CheckSlip } from './CheckSlip';

export function formatDialogueLine(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  if (/^[「『“"（(]/.test(trimmed)) return trimmed;
  return `「${trimmed}」`;
}

export interface TurnActionContext {
  turnId: string;
  copyText: string;
  editSeedText: string;
}

interface StoryBlockRowProps {
  block: StoryBlock;
  isFirstIntro: boolean;
  isFresh: boolean;
  typewriterReveal?: boolean;
  busy: boolean;
  turnAction: TurnActionContext | null;
  onCopyTurn?: (text: string) => void;
  onBacktrackTurn?: (turnId: string) => void;
  onReviseTurn?: (turnId: string, text: string) => Promise<boolean>;
  onEditFactTurn?: (turnId: string, text: string) => Promise<boolean>;
}

/**
 * Memoized single story block row so scrolling, typing, and thinking timers
 * never re-render historical novel prose on long campaigns.
 */
export const StoryBlockRow = memo(function StoryBlockRow({
  block,
  isFirstIntro,
  isFresh,
  typewriterReveal = false,
  busy,
  turnAction,
  onCopyTurn,
  onBacktrackTurn,
  onReviseTurn,
  onEditFactTurn
}: StoryBlockRowProps) {
  const [copied, setCopied] = useState(false);
  const [confirmBacktrack, setConfirmBacktrack] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [touchSelected, setTouchSelected] = useState(false);

  const shouldAnimateText =
    typewriterReveal &&
    isFresh &&
    (block.kind === 'narration' || block.kind === 'dialogue' || block.kind === 'ending');
  const fullText = block.kind === 'dialogue' ? formatDialogueLine(block.text) : block.text;
  const [revealedCount, setRevealedCount] = useState<number>(() =>
    shouldAnimateText ? 0 : fullText.length
  );

  useEffect(() => {
    if (!shouldAnimateText) {
      setRevealedCount(fullText.length);
      return;
    }
    setRevealedCount(0);
    let rafId = 0;
    const started = performance.now();
    // ~56 chars/sec (fast enough to feel responsive & poetic, max ~2.8s even on long prose)
    const charsPerSec = Math.max(54, fullText.length / 2.6);
    const step = (now: number) => {
      const next = Math.min(fullText.length, Math.floor(((now - started) / 1000) * charsPerSec) + 2);
      setRevealedCount(next);
      if (next < fullText.length) {
        rafId = window.requestAnimationFrame(step);
      }
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [shouldAnimateText, fullText, block.block_id]);

  const displayText =
    revealedCount >= fullText.length ? fullText : fullText.slice(0, revealedCount);

  const handleCopy = () => {
    if (!turnAction) return;
    onCopyTurn?.(turnAction.copyText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const renderContent = () => {
    if (block.kind === 'scene_break') {
      return (
        <div className="story-scene-break">
          <div className="story-scene-break-inner">
            <span className="story-scene-break-title">{block.text}</span>
            {block.scene_meta && (
              <span className="story-scene-break-meta tabular">
                {block.scene_meta.lunar_date} · {block.scene_meta.time_of_day} ·{' '}
                {block.scene_meta.location_label}
              </span>
            )}
          </div>
        </div>
      );
    }

    if (block.kind === 'intro_fixed') {
      const introParts = block.text
        .split(/\r?\n+/)
        .map((line) => line.trim())
        .filter(Boolean);
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {introParts.map((part, pIdx) => (
            <div
              key={`${block.block_id}_${pIdx}`}
              className={`story-intro-block ${isFirstIntro && pIdx === 0 ? 'is-heading' : ''}`}
            >
              {part}
            </div>
          ))}
        </div>
      );
    }

    if (block.kind === 'narration') {
      const paras = displayText
        .split(/\r?\n\s*\r?\n/)
        .map((p) => p.trim())
        .filter(Boolean);
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {paras.map((para, pIdx) => (
            <p key={`${block.block_id}_${pIdx}`} className="story-narration">
              {para}
            </p>
          ))}
        </div>
      );
    }

    if (block.kind === 'dialogue') {
      return (
        <div className="story-dialogue">
          {block.speaker && (
            <div
              className={`story-speaker-line ${!block.speaker.identity_confirmed ? 'is-unconfirmed' : ''}`}
            >
              <span>{block.speaker.display_name}</span>
              {!block.speaker.identity_confirmed && (
                <span className="story-speaker-tag">未辨身份</span>
              )}
            </div>
          )}
          <p className="story-dialogue-text">{displayText}</p>
        </div>
      );
    }

    if (block.kind === 'player_action') {
      return (
        <div className="story-player-beat">
          <span className="story-player-label">方知宥</span>
          <p className="story-player-text">{block.text}</p>
        </div>
      );
    }

    if (block.kind === 'ooc_question' || block.kind === 'ooc_answer') {
      return (
        <div className="story-ooc-block">
          <span className="story-ooc-tag">
            {block.kind === 'ooc_question' ? '场外提问 · 不推时间' : '场外答复'}
          </span>
          <div>{block.text}</div>
        </div>
      );
    }

    if (block.kind === 'decision_proposal') {
      return <p className="story-narration">{block.text}</p>;
    }

    if (block.kind === 'decision_result' && block.decision_snapshot) {
      return <CheckSlip decision={block.decision_snapshot} interactive={false} disabled={true} />;
    }

    return <div className="story-system-notice">{block.text}</div>;
  };

  return (
    <div
      data-block-id={block.block_id}
      className={`story-block-wrap ${isFresh ? 'is-fresh' : ''} ${editing || confirmBacktrack || touchSelected ? 'is-actions-pinned' : ''}`}
      onClick={(e) => {
        if (revealedCount < fullText.length) {
          setRevealedCount(fullText.length);
          return;
        }
        if (!turnAction) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('button, textarea, input, a')) return;
        if (window.matchMedia('(hover: none)').matches) {
          setTouchSelected((prev) => !prev);
        }
      }}
    >
      {renderContent()}

      {turnAction && (
        <div className="turn-micro-bar" aria-label="该段快捷操作">
          <button
            type="button"
            className="turn-micro-btn"
            onClick={handleCopy}
            title="复制本轮文字"
          >
            {copied ? <IconCheck size={12} /> : <IconCopy size={12} />}
            <span>{copied ? '已复制' : '复制'}</span>
          </button>

          {onReviseTurn && onEditFactTurn && (
            <button
              type="button"
              className="turn-micro-btn"
              disabled={busy}
              onClick={() => {
                setConfirmBacktrack(false);
                if (editing) {
                  setEditing(false);
                  setEditDraft('');
                } else {
                  setEditing(true);
                  setEditDraft(turnAction.editSeedText);
                }
              }}
              title="润色或改写本轮"
            >
              <IconEdit size={12} />
              <span>{editing ? '收起' : '改写'}</span>
            </button>
          )}

          {onBacktrackTurn && (
            confirmBacktrack ? (
              <>
                <button
                  type="button"
                  className="turn-micro-btn is-danger"
                  disabled={busy}
                  onClick={() => {
                    setConfirmBacktrack(false);
                    onBacktrackTurn(turnAction.turnId);
                  }}
                >
                  确认回溯
                </button>
                <button
                  type="button"
                  className="turn-micro-btn"
                  onClick={() => setConfirmBacktrack(false)}
                >
                  取消
                </button>
              </>
            ) : (
              <button
                type="button"
                className="turn-micro-btn"
                disabled={busy}
                onClick={() => {
                  setEditing(false);
                  setConfirmBacktrack(true);
                }}
                title="从该节点另开支线"
              >
                <IconHistoryBack size={12} />
                <span>回溯</span>
              </button>
            )
          )}
        </div>
      )}

      {turnAction && editing && onReviseTurn && onEditFactTurn && (
        <div className="turn-inline-editor">
          <textarea
            className="archive-edit-textarea"
            value={editDraft}
            onChange={(e) => setEditDraft(e.target.value)}
            aria-label="编辑该段内容"
          />
          <div className="archive-edit-actions">
            <button
              type="button"
              className="btn btn-subtle"
              style={{ minHeight: 30, padding: '0 10px', fontSize: 12.5 }}
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setEditDraft('');
              }}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ minHeight: 30, padding: '0 11px', fontSize: 12.5 }}
              disabled={busy || editDraft.trim().length === 0}
              onClick={() =>
                void onReviseTurn(turnAction.turnId, editDraft).then((ok) => {
                  if (ok) {
                    setEditing(false);
                    setEditDraft('');
                  }
                })
              }
            >
              仅润色文字
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ minHeight: 30, padding: '0 12px', fontSize: 12.5 }}
              disabled={busy || editDraft.trim().length === 0}
              onClick={() =>
                void onEditFactTurn(turnAction.turnId, editDraft).then((ok) => {
                  if (ok) {
                    setEditing(false);
                    setEditDraft('');
                  }
                })
              }
            >
              改写事实并另开支线
            </button>
          </div>
        </div>
      )}
    </div>
  );
});
