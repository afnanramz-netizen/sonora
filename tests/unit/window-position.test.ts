import { describe, expect, it } from "vitest";

import { keepOnScreen } from "@/lib/rooms/window-position";

const size = { width: 400, height: 260 };
const viewport = { width: 1440, height: 900 };

describe("the floating video window stays wholly on screen", () => {
  it("keeps a position that is already inside", () => {
    expect(keepOnScreen({ left: 300, top: 200 }, size, viewport)).toEqual({ left: 300, top: 200 });
  });

  it("pulls it back from every edge", () => {
    expect(keepOnScreen({ left: -500, top: -500 }, size, viewport)).toEqual({ left: 8, top: 8 });
    expect(keepOnScreen({ left: 5000, top: 5000 }, size, viewport)).toEqual({ left: 1440 - 400 - 8, top: 900 - 260 - 8 });
  });

  it("starts at the edge when the screen is smaller than the window", () => {
    expect(keepOnScreen({ left: 50, top: 50 }, size, { width: 320, height: 200 })).toEqual({ left: 8, top: 8 });
  });
});
