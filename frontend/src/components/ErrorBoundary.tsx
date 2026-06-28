import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}
interface State {
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    // eslint-disable-next-line no-console
    console.error("Strata UI error:", error);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-ink flex items-center justify-center p-6">
          <div className="panel p-8 max-w-md text-center">
            <h2 className="text-[18px] font-semibold mb-2">Something went wrong</h2>
            <p className="text-[13px] text-fg-secondary mb-5">
              The interface hit an unexpected error. Reloading usually fixes it.
            </p>
            <button onClick={() => window.location.reload()} className="btn-primary mx-auto">
              Reload Strata
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
