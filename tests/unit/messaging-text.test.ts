import { describe, expect, it } from "vitest";

import { activeMentionQuery, describeTyping, insertMention, messagePath, parseMessageLink, safeHref, tokenizeMessage } from "@/lib/messaging/text";

describe("links", () => {
  it("links http and https addresses and nothing else", () => {
    expect(tokenizeMessage("see https://example.com/page now")).toEqual([
      { type: "text", text: "see " },
      { type: "link", text: "https://example.com/page", href: "https://example.com/page" },
      { type: "text", text: " now" },
    ]);
    for (const bad of ["javascript:alert(1)", "data:text/html,<script>", "file:///etc/passwd", "ftp://example.com", "vbscript:x"]) {
      expect(tokenizeMessage(`click ${bad}`).every((token) => token.type === "text"), bad).toBe(true);
      expect(safeHref(bad), bad).toBeNull();
    }
  });

  it("leaves trailing punctuation outside the link and keeps a bracket that belongs to the address", () => {
    expect(tokenizeMessage("(see https://example.com/a).")).toEqual([
      { type: "text", text: "(see " },
      { type: "link", text: "https://example.com/a", href: "https://example.com/a" },
      { type: "text", text: ")." },
    ]);
    const wiki = tokenizeMessage("https://en.wikipedia.org/wiki/Thing_(band)!");
    expect(wiki[0]).toMatchObject({ type: "link", text: "https://en.wikipedia.org/wiki/Thing_(band)" });
  });

  it("refuses addresses with a user name or password in them, and very long ones", () => {
    expect(safeHref("https://trusted.com@evil.example/")).toBeNull();
    expect(safeHref(`https://example.com/${"a".repeat(2100)}`)).toBeNull();
    expect(safeHref("not a url")).toBeNull();
  });

  it("never turns markup into anything but text", () => {
    const tokens = tokenizeMessage(`<img src=x onerror=alert(1)> <a href="javascript:alert(2)">x</a>`);
    expect(tokens).toEqual([{ type: "text", text: `<img src=x onerror=alert(1)> <a href="javascript:alert(2)">x</a>` }]);
  });

  it("keeps all of the text, in order", () => {
    const body = "a https://x.example/1 b https://y.example/2, c";
    const joined = tokenizeMessage(body).map((token) => token.text).join("");
    expect(joined).toBe(body);
  });
});

describe("mentions", () => {
  it("highlights only the people the server recorded as mentioned", () => {
    const tokens = tokenizeMessage("hi @Ben and @stranger", ["ben"]);
    expect(tokens).toEqual([
      { type: "text", text: "hi " },
      { type: "mention", text: "@Ben", username: "ben" },
      { type: "text", text: " and @stranger" },
    ]);
  });
  it("does not treat an email address or a longer word as a mention", () => {
    expect(tokenizeMessage("mail me at ben@example.com", ["example"]).every((token) => token.type === "text")).toBe(true);
    expect(tokenizeMessage("@benjamin_x", ["ben"]).every((token) => token.type === "text")).toBe(true);
  });
  it("finds mentions next to links and keeps everything in order", () => {
    const body = "@ben look https://x.example/@ben ok";
    const tokens = tokenizeMessage(body, ["ben"]);
    expect(tokens.map((token) => token.text).join("")).toBe(body);
    expect(tokens.filter((token) => token.type === "mention")).toHaveLength(1); // not the one inside the address
  });
});

describe("typing a mention", () => {
  it("finds the @word under the caret", () => {
    expect(activeMentionQuery("hello @be", 9)).toEqual({ start: 6, query: "be" });
    expect(activeMentionQuery("@", 1)).toEqual({ start: 0, query: "" });
    expect(activeMentionQuery("hello @be and more", 9)).toEqual({ start: 6, query: "be" });
    expect(activeMentionQuery("mail ben@ex", 11)).toBeNull();
    expect(activeMentionQuery("no mention", 10)).toBeNull();
    expect(activeMentionQuery("@ben done", 9)).toBeNull();
  });
  it("replaces it with the chosen name", () => {
    expect(insertMention("hello @be and more", 9, 6, "ben_k")).toEqual({ text: "hello @ben_k  and more", caret: 13 });
  });
});

describe("small helpers", () => {
  it("says who is typing", () => {
    expect(describeTyping([])).toBe("");
    expect(describeTyping(["Ana"])).toBe("Ana is typing");
    expect(describeTyping(["Ana", "Ben"])).toBe("Ana and Ben are typing");
    expect(describeTyping(["Ana", "Ben", "Cy"])).toBe("3 people are typing");
  });
  it("builds a link to a message on this site", () => {
    expect(messagePath({ id: "m1", seq: 7, roomId: "r1", conversationId: null })).toBe("/rooms/r1?message=m1&seq=7");
    expect(messagePath({ id: "m1", seq: 7, roomId: null, conversationId: "c1" })).toBe("/messages/c1?message=m1&seq=7");
  });

  it("reads a message link back, and refuses a malformed one", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const params = (query: string) => new URLSearchParams(query);
    expect(parseMessageLink(params(`message=${id}&seq=42`))).toEqual({ id, seq: 42 });
    for (const bad of ["", `message=${id}`, `seq=4`, `message=nope&seq=4`, `message=${id}&seq=0`, `message=${id}&seq=-3`, `message=${id}&seq=1.5`, `message=${id}&seq=abc`, `message=${id}&seq=99999999999999999999`]) {
      expect(parseMessageLink(params(bad)), bad).toBeNull();
    }
  });
});
