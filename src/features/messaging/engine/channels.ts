/** Thrown inside a backend whose owner closed it while it was still connecting. Nobody needs to hear about it. */
export class ConnectionClosed extends Error {
  constructor() {
    super("The chat connection was closed before it finished opening.");
    this.name = "ConnectionClosed";
  }
}

export { dropChannel } from "@/features/live-rooms/hooks/live-client";
