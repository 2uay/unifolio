import React from 'react';
import { reportError } from '@/lib/reportError';

export default class PageErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
    this.handleReset = this.handleReset.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    reportError('PageErrorBoundary', error);
    console.error('[PageErrorBoundary]', error, info);
  }

  handleReset() {
    this.setState({ hasError: false, error: null });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-1 items-center justify-center p-8">
          <div className="max-w-sm w-full text-center space-y-4 rounded-xl border border-border/50 bg-card/60 backdrop-blur-sm p-8 shadow-sm">
            <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mx-auto">
              <span className="text-xl">⚠️</span>
            </div>
            <div>
              <h2 className="text-base font-semibold text-foreground">Something went wrong on this page</h2>
              <p className="text-sm text-muted-foreground mt-1">
                An unexpected error occurred. Try reloading the page or navigating away.
              </p>
            </div>
            <div className="flex gap-2 justify-center">
              <button
                onClick={this.handleReset}
                className="px-4 py-2 rounded-md border border-border/60 bg-secondary text-secondary-foreground text-sm font-medium hover:bg-secondary/80 transition-colors"
              >
                Try again
              </button>
              <button
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
              >
                Reload page
              </button>
            </div>
            {this.state.error && (
              <details className="text-left text-xs text-muted-foreground bg-secondary/60 rounded-lg p-3">
                <summary className="cursor-pointer font-medium mb-1">Error details</summary>
                <pre className="whitespace-pre-wrap break-all">{this.state.error.message}</pre>
              </details>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
