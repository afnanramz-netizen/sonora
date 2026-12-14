"use client";

import { useMemo } from "react";

import { tokenizeMessage } from "@/lib/messaging/text";
import type { ChatMessage } from "@/lib/messaging/types";

/**
 * A message's text. It is drawn only as plain text: links (http and https only,
 * opened in a new tab without handing over this page) and the @names the server
 * recorded as mentions are the only things that stand out. Nothing is ever
 * inserted as HTML.
 */
export function MessageText({ body, mentions, viewerUsername }: { body: string; mentions: ChatMessage["mentions"]; viewerUsername?: string }) {
  const tokens = useMemo(() => tokenizeMessage(body, mentions.map((mention) => mention.username)), [body, mentions]);
  return (
    <p className="text-[15px] leading-6 break-words whitespace-pre-wrap">
      {tokens.map((token, index) => {
        if (token.type === "text") return <span key={index}>{token.text}</span>;
        if (token.type === "link") {
          return (
            <a key={index} href={token.href} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-accent-text underline underline-offset-2 hover:text-ink">
              {token.text}
            </a>
          );
        }
        const me = viewerUsername !== undefined && token.username === viewerUsername.toLowerCase();
        return (
          <span key={index} className={me ? "rounded-md bg-accent/30 px-1 font-semibold text-ink" : "rounded-md bg-accent/15 px-1 font-semibold text-accent-text"}>
            {token.text}
          </span>
        );
      })}
    </p>
  );
}
