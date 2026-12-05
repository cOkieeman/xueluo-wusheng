import { SPECIALTY_OPTIONS } from '../api/mockFixtures';
import type { SpecialtyKey } from '../contracts/public';
import './reader.css';

interface SpecialtyPickerProps {
  disabled: boolean;
  onSelect: (key: SpecialtyKey) => void;
  onCancel: () => void;
}

/**
 * Verbatim §0.3 Character Creation panel.
 * Triggered ONLY when the first real dice check occurs (never forced on title screen!).
 */
export function SpecialtyPicker({ disabled, onSelect, onCancel }: SpecialtyPickerProps) {
  return (
    <section className="specialty-panel" aria-label="首次判定前选择这四年的本事">
      <div className="specialty-rule-box" role="note">
        <span className="specialty-rule-badge">首次检定 · 掷骰说明</span>
        <p className="specialty-rule-text">
          刚才的行动存在成败风险，需掷一颗 <strong>20 面骰（1–20）</strong>：
          <strong>点数 + 本事加值 ≥ 难度</strong> 即成功（可请主持代掷，也可自掷报点）。
          请先挑定方知宥这四年最硬的一项本事，往后对应检定固定 <strong>+2</strong>；选完会先告知难度与成败后果，确认后再落骰。
        </p>
      </div>
      <p className="specialty-quote">
        「这四年你在南边，是怎么过的？你干的是什么，就决定了你哪一样最硬。四样，你挑一样。挑中的那一样，以后凡是碰上它，你多两分把握。」
      </p>
      <div className="specialty-grid">
        {SPECIALTY_OPTIONS.map((opt) => (
          <button
            key={opt.key}
            type="button"
            className="specialty-option"
            disabled={disabled}
            onClick={() => onSelect(opt.key)}
          >
            <span className="specialty-name">{opt.label}</span>
            <span className="specialty-lead">{opt.lead}</span>
            <span className="specialty-detail">{opt.detail}</span>
          </button>
        ))}
      </div>
      <div className="check-actions">
        <button type="button" className="btn btn-subtle" disabled={disabled} onClick={onCancel}>
          暂不尝试 · 收回打算
        </button>
      </div>
    </section>
  );
}
