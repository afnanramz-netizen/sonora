"use client";

import { Component, type ReactNode } from "react";

import { reportError } from "@/lib/observability/report";

interface Props {
  /** Lowercase words naming the feature ("voice.panel"): it appears in the error report. */
  readonly name: string;
  readonly children: ReactNode;
  /**
   * What to show instead of the feature. A function gets `retry` (try the feature again). `null`
   * (the default) shows nothing, for features that are decoration or that the page can do without.
   */
  readonly fallback?: ReactNode | ((retry: () => void) => ReactNode);
}

/**
 * Keeps one broken feature from taking the whole page (and the music, the room and the voice call
 * that keep running in the app shell) down with it. The error is reported once through
 * reportError (redacted, with the app's counts and states) and the rest of the page carries on.
 */
export class FeatureErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: Error) {
    reportError(error, `boundary.${this.props.name}`);
  }

  retry = () => this.setState({ failed: false });

  override render() {
    if (!this.state.failed) return this.props.children;
    const { fallback } = this.props;
    return typeof fallback === "function" ? fallback(this.retry) : (fallback ?? null);
  }
}
