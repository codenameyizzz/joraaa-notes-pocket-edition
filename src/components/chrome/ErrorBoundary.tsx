import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected render error' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[joraaa-notes] UI ErrorBoundary caught:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="nt-chassis">
          <div
            className="nt-chassis-inner"
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              gap: '14px',
              padding: '24px',
            }}
          >
            <div className="hw-lcd hw-lcd--textured" style={{ padding: '16px 20px', maxWidth: '480px' }}>
              <div style={{ fontWeight: 700 }}>JORAAA-NOTES // RECOVERY MODE</div>
              <div style={{ marginTop: '8px', color: 'var(--lcd-2)', fontFamily: 'var(--font-editor)', fontSize: '12px' }}>
                {this.state.message}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="hw-btn hw-btn--accent"
                onClick={() => this.setState({ hasError: false, message: '' })}
              >
                RECOVER VIEW
              </button>
              <button type="button" className="hw-btn" onClick={() => window.location.reload()}>
                RELOAD APP
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
