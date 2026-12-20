/**
 * Where the floating video window sits after someone has dragged it. YouTube's
 * rules want the whole player on screen, so a position is always pulled back
 * inside the window, also after the browser window changes size.
 */
export interface WindowPosition {
  readonly left: number;
  readonly top: number;
}

/** Space kept between the video window and the edge of the screen. */
export const WINDOW_MARGIN_PX = 8;

export function keepOnScreen(
  position: WindowPosition,
  size: { readonly width: number; readonly height: number },
  viewport: { readonly width: number; readonly height: number },
  margin = WINDOW_MARGIN_PX,
): WindowPosition {
  const clamp = (value: number, room: number) => Math.round(Math.min(Math.max(value, margin), Math.max(margin, room - margin)));
  return { left: clamp(position.left, viewport.width - size.width), top: clamp(position.top, viewport.height - size.height) };
}
