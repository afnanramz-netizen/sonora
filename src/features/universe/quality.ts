/**
 * Which version of the universe a device gets (docs/sonora-redesign/PERFORMANCE_AND_RESPONSIVENESS.md).
 *
 *  - "full":  mouse-driven computer. Reflective floor, glow, all particles.
 *  - "lite":  touch tablet, or a computer that turned out too slow. Same rooms, simpler light.
 *  - "still": phone, no 3D support, data saving, or no graphics chip. A picture of the universe; a visitor on
 *             any of these but the second may ask for "lite".
 */
export type UniverseTier = "full" | "lite" | "still";

export interface UniverseDevice {
  readonly webgl: boolean;
  readonly saveData: boolean;
  readonly mobile: boolean;
  readonly finePointer: boolean;
  /** The "graphics chip" is really the processor: 3D would crawl. */
  readonly software: boolean;
}

export function universeTier(device: UniverseDevice, asked3D = false): UniverseTier {
  if (!device.webgl) return "still";
  if (device.mobile) return asked3D ? "lite" : "still";
  if (device.saveData || device.software) return asked3D ? "lite" : "still";
  return device.finePointer ? "full" : "lite";
}

/** A still-picture device may offer "View in 3D" only when it can actually draw it. */
export function mayAskFor3D(device: UniverseDevice): boolean {
  return device.webgl && (device.mobile || device.saveData || device.software);
}

/** Is the browser drawing 3D with the processor? Judged by the name the graphics driver reports. */
export function isSoftwareRenderer(name: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}
