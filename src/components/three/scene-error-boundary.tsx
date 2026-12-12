"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * Catches anything that goes wrong while a 3D scene loads or renders (a failed
 * download, a lost graphics context, a shader error) and tells the parent, which
 * then keeps showing the static poster. The page itself never breaks.
 */
export class SceneErrorBoundary extends Component<
  { children: ReactNode; onError: (error: Error) => void },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn("3D scene unavailable, showing the static image instead.", error, info.componentStack);
    this.props.onError(error);
  }

  override render() {
    return this.state.failed ? null : this.props.children;
  }
}
