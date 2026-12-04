import { useEffect, useState } from 'react';
import type { GenerationStage } from '../contracts/public';
import { IconStop } from '../design/icons';

function getThinkingLabel(stage: GenerationStage | null | undefined, sec: number): string {
  if (stage === 'repairing') return '正在复核场景边界';
  if (stage === 'extracting') return '正文已成，整理本回记录';
  if (stage === 'writing') {
    return sec >= 10 ? '仍在执笔行文，请稍候' : '正在执笔行文';
  }
  if (sec >= 15) return '仍在落笔，请稍候';
  if (sec >= 6) return '正在斟酌行文';
  return '正在落笔';
}

interface InkThinkingStripProps {
  startedAt?: number;
  stage?: GenerationStage | null;
  onStopGeneration?: () => void;
}

/**
 * Self-contained waiting indicator so its 1-second timer never triggers
 * re-renders across the full NovelReader story block list.
 */
export function InkThinkingStrip({ startedAt, stage, onStopGeneration }: InkThinkingStripProps) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    const baseTime = startedAt ?? Date.now();
    setElapsedSec(Math.max(0, Math.floor((Date.now() - baseTime) / 1000)));
    const timer = window.setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - baseTime) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  return (
    <div className="ink-thinking-strip" role="status" aria-live="polite">
      <div className="ink-thinking-left">
        <span className="ink-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="ink-thinking-label">{getThinkingLabel(stage, elapsedSec)}</span>
        {elapsedSec > 0 && <span className="ink-thinking-time tabular">{elapsedSec}s</span>}
      </div>
      {onStopGeneration && (
        <button
          type="button"
          className="btn btn-subtle"
          style={{ minHeight: 28, padding: '0 10px', fontSize: 12 }}
          onClick={onStopGeneration}
        >
          <IconStop size={12} />
          <span>停止</span>
        </button>
      )}
    </div>
  );
}
