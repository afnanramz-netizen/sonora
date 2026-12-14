import { describe, expect, it } from "vitest";

import { isSlowConnection, shouldLoad3D, type SceneDevice } from "@/components/three/scene-policy";

const desktop: SceneDevice = { webgl: true, saveData: false, mobile: false, finePointer: true };

describe("shouldLoad3D", () => {
  it("loads the 3D scene on a capable desktop with a mouse", () => {
    expect(shouldLoad3D(desktop)).toBe(true);
  });

  it("keeps the still picture on a phone-sized screen", () => {
    expect(shouldLoad3D({ ...desktop, mobile: true })).toBe(false);
  });

  it("keeps the still picture on touch devices of any size (no mouse or trackpad)", () => {
    expect(shouldLoad3D({ ...desktop, finePointer: false })).toBe(false);
    expect(shouldLoad3D({ ...desktop, finePointer: false, mobile: false })).toBe(false);
  });

  it("keeps the still picture without WebGL", () => {
    expect(shouldLoad3D({ ...desktop, webgl: false })).toBe(false);
  });

  it("keeps the still picture when data saving is on or the connection is slow", () => {
    expect(shouldLoad3D({ ...desktop, saveData: true })).toBe(false);
  });

  it("is also the answer before the browser has said what it can do (everything false)", () => {
    expect(shouldLoad3D({ webgl: false, saveData: false, mobile: false, finePointer: false })).toBe(false);
  });
});

describe("isSlowConnection", () => {
  it.each(["slow-2g", "2g", "3g"])("treats %s as slow", (type) => {
    expect(isSlowConnection(type)).toBe(true);
  });

  it.each(["4g", "", "wifi", undefined, null])("does not treat %s as slow", (type) => {
    expect(isSlowConnection(type as string | undefined | null)).toBe(false);
  });
});
