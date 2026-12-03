import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

/**
 * Global Ink-Pine crash recovery boundary so unexpected runtime errors
 * never leave players stranded on a blank white screen.
 */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || '界面渲染遇到未预期中断'
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[AppErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="app-crash-shell" role="alert">
        <div className="app-crash-card">
          <div className="cinnabar-seal-mark" aria-hidden="true">
            <span>哀</span>
            <span>鸿</span>
          </div>
          <h1 className="app-crash-title">卷页微损</h1>
          <p className="app-crash-desc">
            界面方才遇到一处意外波动，你的本机存档仍安然无恙。点击下方即可重整画卷继续阅读。
          </p>
          {this.state.message && <p className="app-crash-detail">{this.state.message}</p>}
          <button
            type="button"
            className="btn btn-brass"
            style={{ minHeight: 42, padding: '0 24px' }}
            onClick={() => window.location.reload()}
          >
            重整画卷
          </button>
        </div>
      </div>
    );
  }
}
