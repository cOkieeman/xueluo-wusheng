import type { RuntimeErrorPayload } from '../contracts/public';
import { IconAlert, IconClose, IconKey, IconRefresh } from '../design/icons';
import './play.css';

interface ConflictBannerProps {
  error: RuntimeErrorPayload | null;
  onSync: () => void;
  onRetrySameOperation: () => void;
  onOpenModelSettings?: () => void;
  onDismiss: () => void;
}

export function ConflictBanner({
  error,
  onSync,
  onRetrySameOperation,
  onOpenModelSettings,
  onDismiss
}: ConflictBannerProps) {
  if (!error) return null;

  return (
    <div className="conflict-banner" role="alert">
      <div className="conflict-banner-msg">
        <IconAlert size={17} />
        <div>
          <div>{error.message}</div>
          {error.error_code === 'STATE_CONFLICT' && (
            <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
              草稿已保留，请先同步。
            </div>
          )}
        </div>
      </div>

      <div className="conflict-banner-actions">
        {error.recovery_action === 'configure_model' && onOpenModelSettings && (
          <button type="button" className="btn btn-primary" onClick={onOpenModelSettings}>
            <IconKey size={14} />
            <span>配置模型</span>
          </button>
        )}
        {error.recovery_action === 'sync_player_state' && (
          <button type="button" className="btn btn-cinnabar" onClick={onSync}>
            <IconRefresh size={14} />
            <span>同步</span>
          </button>
        )}
        {error.recovery_action === 'retry_same_operation' && (
          <button type="button" className="btn btn-primary" onClick={onRetrySameOperation}>
            <IconRefresh size={14} />
            <span>重试</span>
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          onClick={onDismiss}
          aria-label="关闭提示"
        >
          <IconClose size={15} />
        </button>
      </div>
    </div>
  );
}
