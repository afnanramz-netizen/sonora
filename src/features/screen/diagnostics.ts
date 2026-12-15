import type { ScreenControllerSnapshot } from "./screen-controller";

/** Counts and states of screen sharing, for error reports. No names, no ids, no content. */
export function screenReading(snapshot: ScreenControllerSnapshot): Record<string, number | boolean | string> {
  const { screen } = snapshot;
  return {
    ready: screen.ready,
    notSetUp: screen.notSetUp,
    sharing: screen.share !== null,
    presenter: screen.presenter.phase,
    viewers: screen.presenter.viewers.length,
    watching: screen.viewer.phase,
    attempts: screen.viewer.attempts,
    problem: screen.problem !== null,
    relay: screen.relayAvailable,
    availability: snapshot.availability,
  };
}
