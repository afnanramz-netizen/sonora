import { registerDiagnostics } from "@/lib/observability/diagnostics";

import { dropChannel, openLiveConnection, type LiveConfig, type LiveConnection } from "./live-client";

/** The raw states Supabase's channel reports. */
export type TopicState = "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED" | (string & {});

export interface TopicListener {
  /** Something was broadcast on the channel. (The message carries no private details; callers re-read what they show.) */
  onMessage(): void;
  /** The channel joined, dropped or failed. A listener that arrives late is told the current state at once. */
  onState(state: TopicState): void;
}

interface Entry {
  readonly listeners: Set<TopicListener>;
  state: TopicState | null;
  connection: LiveConnection | null;
  stopped: boolean;
}

type Open = (config: LiveConfig) => Promise<LiveConnection>;

/**
 * Many parts of a page can want the same private channel (the invitations list and the
 * friends list both want "user:<me>"). Supabase gives out ONE channel per name, and
 * whoever leaves it first would silence the others, so they all listen through here
 * instead: the channel is joined once, every message goes to every listener, and it is
 * left when the last listener leaves.
 */
export class TopicShare {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly open: Open = openLiveConnection) {}

  /** For tests and diagnostics. */
  stats(): { channels: number; listeners: number } {
    let listeners = 0;
    for (const entry of this.entries.values()) listeners += entry.listeners.size;
    return { channels: this.entries.size, listeners };
  }

  /** Starts listening; returns the function that stops. */
  listen(config: LiveConfig, topic: string, listener: TopicListener): () => void {
    // The topic names the person ("user:<id>"), so callers need not agree on whether they pass the viewer's id.
    const key = `${config.supabaseUrl}\n${topic}`;
    const entry = this.entries.get(key) ?? this.start(key, config, topic);
    entry.listeners.add(listener);
    if (entry.state !== null) listener.onState(entry.state);

    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      entry.listeners.delete(listener);
      if (entry.listeners.size === 0) this.stop(key, entry);
    };
  }

  private start(key: string, config: LiveConfig, topic: string): Entry {
    const entry: Entry = { listeners: new Set(), state: null, connection: null, stopped: false };
    this.entries.set(key, entry);

    const tell = (state: TopicState) => {
      entry.state = state;
      for (const listener of [...entry.listeners]) if (entry.listeners.has(listener)) listener.onState(state);
    };

    void (async () => {
      const connection = await this.open(config);
      entry.connection = connection;
      if (entry.stopped) {
        connection.close();
        return;
      }
      // An earlier copy of this channel may still be shutting down on the shared connection.
      await dropChannel(connection.client, topic);
      if (entry.stopped) {
        connection.close();
        return;
      }
      connection.client
        .channel(topic, { config: { private: true } })
        .on("broadcast", { event: "*" }, () => {
          // A listener that left while this message was being handed out must not hear it.
          for (const listener of [...entry.listeners]) if (entry.listeners.has(listener)) listener.onMessage();
        })
        .subscribe((state) => {
          if (!entry.stopped) tell(state);
        });
    })().catch(() => {
      if (entry.stopped) return;
      // Forget it, so the next listener tries again; the current ones fall back to checking on a timer.
      if (this.entries.get(key) === entry) this.entries.delete(key);
      tell("CHANNEL_ERROR");
    });

    return entry;
  }

  private stop(key: string, entry: Entry): void {
    entry.stopped = true;
    if (this.entries.get(key) === entry) this.entries.delete(key);
    entry.connection?.close();
    entry.connection = null;
  }
}

const topics = new TopicShare();
registerDiagnostics("topics", () => topics.stats());

/** See TopicShare. Uses this tab's shared live connection. */
export function listenToTopic(config: LiveConfig, topic: string, listener: TopicListener): () => void {
  return topics.listen(config, topic, listener);
}
