import * as THREE from "three";

/**
 * Small pictures drawn in the browser when the scene starts, so nothing has to be downloaded and nothing
 * needs a licence. Each one is made once, shared, and disposed with the scene (materials.ts).
 */
function canvas(width: number, height = width): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  return [element, element.getContext("2d")!];
}

/** A repeatable "random" number stream, so the universe looks the same on every visit. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

/** A soft round light, used for glows and contact shadows on floors. */
export function glowTexture(): THREE.CanvasTexture {
  const [element, ctx] = canvas(128);
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.35, "rgba(255,255,255,0.35)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(element);
}

/** Turns a grey height picture into a normal map (which way each point of a surface leans). */
function normalMapFrom(source: CanvasRenderingContext2D, width: number, height: number, strength: number): THREE.CanvasTexture {
  const heights = source.getImageData(0, 0, width, height).data;
  const [element, ctx] = canvas(width, height);
  const out = ctx.createImageData(width, height);
  const at = (x: number, y: number) => heights[(((y + height) % height) * width + ((x + width) % width)) * 4]! / 255;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const dy = (at(x, y - 1) - at(x, y + 1)) * strength;
      const length = Math.hypot(dx, dy, 1);
      const i = (y * width + x) * 4;
      out.data[i] = (dx / length) * 127 + 128;
      out.data[i + 1] = (dy / length) * 127 + 128;
      out.data[i + 2] = (1 / length) * 127 + 128;
      out.data[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  const texture = new THREE.CanvasTexture(element);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** Fine streaks: brushed titanium. */
export function brushedNormalMap(): THREE.CanvasTexture {
  const size = 256;
  const [, ctx] = canvas(size);
  const random = seeded(7);
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 2600; i++) {
    const shade = 90 + Math.floor(random() * 80);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(random() * size, random() * size, 20 + random() * 90, 1);
  }
  return normalMapFrom(ctx, size, size, 1.6);
}

/** Fine lines of latitude, like the grooves of a record: the detail on the music core. */
export function grooveNormalMap(): THREE.CanvasTexture {
  const [, ctx] = canvas(8, 1024);
  for (let y = 0; y < 1024; y++) {
    const wide = Math.floor(y / 128) % 2 === 0;
    const shade = 128 + Math.round(Math.sin((y / (wide ? 9 : 5)) * Math.PI) * 60);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, 8, 1);
  }
  return normalMapFrom(ctx, 8, 1024, 1.4);
}

/** Woven threads: the lounge seats. */
export function fabricNormalMap(): THREE.CanvasTexture {
  const size = 128;
  const [, ctx] = canvas(size);
  const random = seeded(19);
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const shade = ((x + y) % 4 === 0 ? 150 : 105) + Math.floor(random() * 25);
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const texture = normalMapFrom(ctx, size, size, 1.2);
  texture.repeat.set(10, 4);
  return texture;
}

/** A soft diagonal streak of light across a clear pane. */
export function sheenTexture(): THREE.CanvasTexture {
  const [element, ctx] = canvas(128);
  const gradient = ctx.createLinearGradient(0, 0, 128, 128);
  gradient.addColorStop(0.18, "rgba(255,255,255,0)");
  gradient.addColorStop(0.34, "rgba(235,246,255,0.85)");
  gradient.addColorStop(0.4, "rgba(255,255,255,0.08)");
  gradient.addColorStop(0.62, "rgba(255,255,255,0)");
  gradient.addColorStop(0.72, "rgba(190,225,245,0.35)");
  gradient.addColorStop(0.8, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(element);
}

/**
 * TEMPORARY cover art: SONORA's own abstract compositions, marked "PLACEHOLDER". No real album, artist or
 * track is shown or implied. Provider artwork (Spotify, YouTube) must never be fed into the 3D scene: their
 * rules forbid tilting, lighting or overlaying it.
 */
export function placeholderCover(variant: number, labelled = true): THREE.CanvasTexture {
  const size = 512;
  const [element, ctx] = canvas(size);
  const palettes = [
    ["#0a1420", "#b7c8d4", "#75d8ed"],
    ["#111b27", "#75d8ed", "#f0f4f6"],
    ["#161b22", "#d9c3a5", "#b7c8d4"],
    ["#06101a", "#4d9fc4", "#b7c8d4"],
    ["#1a2430", "#f0f4f6", "#607789"],
    ["#0d131b", "#d9c3a5", "#75d8ed"],
  ] as const;
  const [ground, first, second] = palettes[variant % palettes.length]!;
  const random = seeded(101 + variant * 37);

  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, size, size);
  ctx.lineCap = "round";
  const kind = variant % 6;
  if (kind === 0) {
    for (let i = 1; i < 14; i++) {
      ctx.strokeStyle = i % 3 === 0 ? second : first;
      ctx.lineWidth = i % 3 === 0 ? 5 : 2;
      ctx.beginPath();
      ctx.arc(size * 0.62, size * 0.44, i * 20, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (kind === 1) {
    for (let row = 0; row < 26; row++) {
      ctx.strokeStyle = row % 7 === 3 ? second : first;
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let x = 0; x <= size; x += 8) {
        const y = 70 + row * 14 + Math.sin(x / 46 + row * 0.35) * 30 * Math.sin((x / size) * Math.PI);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else if (kind === 2) {
    ctx.fillStyle = first;
    ctx.beginPath();
    ctx.arc(size / 2, size * 0.62, size * 0.3, Math.PI, 0);
    ctx.fill();
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = second;
      ctx.fillRect(size * 0.2, size * 0.66 + i * 14, size * 0.6, 9 - i);
    }
  } else if (kind === 3) {
    for (let i = 0; i < 34; i++) {
      const height = 40 + random() * 300;
      ctx.fillStyle = i % 6 === 0 ? second : first;
      ctx.fillRect(38 + i * 13, (size - height) / 2, 6, height);
    }
  } else if (kind === 4) {
    ctx.translate(size / 2, size / 2);
    for (let i = 0; i < 18; i++) {
      ctx.rotate(Math.PI / 18);
      ctx.strokeStyle = i % 2 ? first : second;
      ctx.lineWidth = 2;
      ctx.strokeRect(-150, -150, 300, 300);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  } else {
    const glow = ctx.createRadialGradient(size * 0.35, size * 0.35, 10, size * 0.5, size * 0.5, size * 0.45);
    glow.addColorStop(0, "#f0f4f6");
    glow.addColorStop(0.25, second);
    glow.addColorStop(1, ground);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = first;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(size / 2, size / 2, size * 0.47, size * 0.13, -0.35, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (labelled) {
    ctx.fillStyle = "rgba(240,244,246,0.85)";
    ctx.font = "600 19px Manrope, system-ui, sans-serif";
    ctx.fillText("PLACEHOLDER", 26, size - 26);
  }

  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
