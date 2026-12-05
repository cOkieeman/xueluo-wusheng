import { useEffect, useRef, useState } from 'react';
import type { PendingDecision } from '../contracts/public';
import { IconDice } from '../design/icons';
import { triggerHaptic } from '../platform/bridge';
import { audioEngine } from '../presentation/audioEngine';
import './reader.css';

interface CheckSlipProps {
  decision: PendingDecision;
  interactive: boolean;
  disabled: boolean;
  onConfirmGmRoll?: () => void;
  onChooseSelfRoll?: () => void;
  onSubmitPlayerRoll?: (rawRoll: number) => void;
  onCancel?: () => void;
}

/**
 * Inline Dice Proposal & Locked Result Slip.
 * - Shows DC, bonus, and stakes BEFORE roll (zero dice number shown prior to confirmation).
 * - Honestly discloses `tutorial_scripted` source without claiming fair RNG (R05).
 * - Never permits re-rolling once resolved (R08).
 */
export function CheckSlip({
  decision,
  interactive,
  disabled,
  onConfirmGmRoll,
  onChooseSelfRoll,
  onSubmitPlayerRoll,
  onCancel
}: CheckSlipProps) {
  const [selfRollText, setSelfRollText] = useState('12');
  const [rollError, setRollError] = useState<string | null>(null);
  const isResolved = decision.status === 'resolved' || decision.raw_roll !== null;
  const [displayRoll, setDisplayRoll] = useState<number | null>(decision.raw_roll);
  const [rollingAnim, setRollingAnim] = useState(false);
  const [verdictStamped, setVerdictStamped] = useState(isResolved);
  const prevRawRef = useRef<number | null>(decision.raw_roll);

  // Trigger brief tactile d20 tumble + seal stamp ONLY when a roll transitions from null -> number live
  useEffect(() => {
    const nextRaw = decision.raw_roll;
    if (nextRaw === null) {
      prevRawRef.current = null;
      setDisplayRoll(null);
      setRollingAnim(false);
      setVerdictStamped(false);
      return;
    }
    const reduced = document.documentElement.getAttribute('data-reduced-motion') === 'true';
    if (prevRawRef.current === null && !reduced) {
      prevRawRef.current = nextRaw;
      setRollingAnim(true);
      setVerdictStamped(false);
      audioEngine.playUiSfx('dice');
      triggerHaptic('medium');
      let ticks = 0;
      const interval = window.setInterval(() => {
        ticks += 1;
        setDisplayRoll(1 + Math.floor(Math.random() * 20));
        if (ticks >= 8) {
          window.clearInterval(interval);
          setDisplayRoll(nextRaw);
          setRollingAnim(false);
          setVerdictStamped(true);
          audioEngine.playUiSfx(decision.succeeded ? 'pass' : 'fail');
          triggerHaptic(decision.succeeded ? 'success' : 'warning');
        }
      }, 62);
      return () => window.clearInterval(interval);
    }
    prevRawRef.current = nextRaw;
    setDisplayRoll(nextRaw);
    setRollingAnim(false);
    setVerdictStamped(true);
  }, [decision.raw_roll, decision.succeeded]);

  const isTutorial =
    decision.rule_ref === '00§5.1-eavesdrop-tutorial' || decision.rule_ref === '00§5.1';
  const awaitingSelfRoll = decision.status === 'awaiting_player_roll';

  const handleGmRoll = () => {
    audioEngine.playUiSfx('dice');
    onConfirmGmRoll?.();
  };

  const handleSelfRoll = () => {
    const num = Number(selfRollText);
    if (!Number.isInteger(num) || num < 1 || num > 20 || !onSubmitPlayerRoll) {
      setRollError('请输入 1 至 20 的整数点数');
      return;
    }
    setRollError(null);
    audioEngine.playUiSfx('dice');
    onSubmitPlayerRoll(num);
  };

  return (
    <div className={`check-slip ${isResolved ? 'is-resolved' : ''}`}>
      <div className="check-slip-header">
        <div className="check-slip-title">
          <IconDice size={17} />
          <span>{decision.action_summary}</span>
        </div>
        <span className="check-dc-pill tabular">
          难度 {decision.difficulty_dc}
          {decision.bonus > 0 && decision.specialty_label
            ? ` · ${decision.specialty_label} +${decision.bonus}`
            : ' · 加值 +0'}
        </span>
      </div>

      {!isResolved && (
        <>
          <div className="check-stakes-grid">
            <div className="check-stake-item">
              <span className="check-stake-label">成</span>
              {decision.success_stakes}
            </div>
            <div className="check-stake-item">
              <span className="check-stake-label">败</span>
              {decision.failure_stakes}
            </div>
          </div>
          {interactive && (
            <div className="check-rule-hint">
              {isTutorial
                ? '教学说明：掷 1 颗 20 面骰，点数 + 加值 ≥ 难度即成功；可请主持代掷示范、自行报点，或换个办法。'
                : '规则：掷 1 颗 20 面骰，点数 + 加值 ≥ 难度即成；可请主持代掷、自掷报点，或「换个办法」收回打算。'}
            </div>
          )}
        </>
      )}

      {isResolved && decision.raw_roll !== null && decision.total !== null && (
        <>
          <div className={`check-result-banner ${rollingAnim ? 'is-rolling' : ''}`}>
            <div className="check-result-left">
              <span
                className={`check-die-medallion tabular ${rollingAnim ? 'is-rolling' : ''} ${
                  !rollingAnim && verdictStamped ? (decision.succeeded ? 'is-pass' : 'is-fail') : ''
                }`}
                aria-hidden="true"
              >
                {displayRoll ?? decision.raw_roll}
              </span>
              <div className="check-result-detail">
                <span className="check-result-math tabular">
                  {rollingAnim ? (
                    <>筹签落定中…</>
                  ) : (
                    <>
                      掷得 {displayRoll ?? decision.raw_roll}
                      {decision.bonus > 0 ? ` + ${decision.bonus}` : ''} = {decision.total}
                    </>
                  )}
                </span>
                <span className="check-result-sub tabular">难度 {decision.difficulty_dc}</span>
              </div>
            </div>
            {verdictStamped && (
              <span
                className={`check-result-verdict is-stamped ${decision.succeeded ? 'is-pass' : 'is-fail'}`}
              >
                {decision.succeeded ? '成' : '未过'}
              </span>
            )}
          </div>
          {decision.source_disclosure && (
            <div className="check-disclosure">{decision.source_disclosure}</div>
          )}
        </>
      )}

      {interactive && !isResolved && (
        <div className="check-actions">
          {!awaitingSelfRoll && decision.allow_gm_roll && onConfirmGmRoll && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={disabled}
              onClick={handleGmRoll}
            >
              {isTutorial ? '主持代掷（教学）' : '主持代掷'}
            </button>
          )}

          {!awaitingSelfRoll && decision.allow_player_self_roll && onChooseSelfRoll && (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={disabled}
              onClick={onChooseSelfRoll}
            >
              自行掷骰
            </button>
          )}

          {decision.allow_player_self_roll && onSubmitPlayerRoll && (
            <div className="self-roll-group">
              <label htmlFor={`roll-${decision.decision_id}`} className="check-disclosure">
                {awaitingSelfRoll ? '报点' : 'd20'}
              </label>
              <input
                id={`roll-${decision.decision_id}`}
                type="number"
                min={1}
                max={20}
                value={selfRollText}
                onChange={(e) => {
                  setSelfRollText(e.target.value);
                  if (rollError) setRollError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSelfRoll();
                  }
                }}
                className="self-roll-input tabular"
                aria-label="自行掷骰点数（1到20）"
              />
              <button
                type="button"
                className={awaitingSelfRoll ? 'btn btn-primary' : 'btn btn-ghost'}
                style={{ minHeight: '30px', padding: '0 10px' }}
                disabled={disabled}
                onClick={handleSelfRoll}
              >
                确认
              </button>
            </div>
          )}

          {onCancel && (
            <button type="button" className="btn btn-subtle" disabled={disabled} onClick={onCancel}>
              换个办法
            </button>
          )}
        </div>
      )}

      {rollError && <div className="check-roll-error" role="alert">{rollError}</div>}
    </div>
  );
}
