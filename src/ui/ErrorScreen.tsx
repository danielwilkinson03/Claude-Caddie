import { Component, type ReactNode } from 'react';

/** Shown instead of a blank page if a screen breaks. Saved data isn't touched. */
export class ErrorScreen extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null };

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  render() {
    if (this.state.message === null) return this.props.children;
    return (
      <main className="screen">
        <h1>Something went wrong</h1>
        <p>Your saved rounds and clubs are still on the phone.</p>
        <p className="muted">{this.state.message}</p>
        <button className="btn primary" onClick={() => location.reload()}>
          Reopen the app
        </button>
      </main>
    );
  }
}
