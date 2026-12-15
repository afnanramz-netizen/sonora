/**
 * An accessibility audit that runs INSIDE a page (it has no imports, so it can be pasted into a
 * browser console as well as run by Playwright). It returns plain data, and checks what a script
 * can check honestly:
 *
 *   names       buttons, links, fields and controls that have no accessible name
 *   images      pictures without an alt attribute
 *   ids         duplicate ids (they break labels and aria references)
 *   headings    no h1, more than one h1, or a skipped level
 *   landmarks   exactly one main; the page has a title and a language
 *   targets     clickable things smaller than 24 x 24 CSS pixels (WCAG 2.2, 2.5.8)
 *   contrast    text below 4.5:1 (3:1 for large text) against the colour behind it, where that can be worked out
 *   controls    form controls whose edge or fill is below 3:1 against what is behind them (WCAG 1.4.11)
 *   motion      CSS animations that keep running (to compare with "reduce motion" on)
 *   skipped     how many text runs and controls could not be judged (transparent gradient text, text over a
 *               picture, a background that cannot be read), so "no problems" never means more than it says
 *
 * It cannot judge meaning (is the label helpful?), reading order, or anything drawn on a canvas or
 * over a picture; those need a person. Only what is visible is checked.
 */
export function auditInPage() {
  // Colours that are still fading (a theme change fades them over about half a second, slower on a busy page)
  // would be read half-way. Let every fade finish first, so what is judged is what the person ends up seeing.
  for (const animation of document.getAnimations()) {
    if (animation.constructor.name === "CSSTransition") animation.finish();
  }
  const visible = (el) => {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    // Text kept for screen readers only (clipped to a single pixel) is not seen, so it has no colour to judge.
    if (rect.width <= 1 && rect.height <= 1) return false;
    const style = getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0.02;
  };
  const describe = (el) => {
    const id = el.id ? `#${el.id}` : "";
    const cls = typeof el.className === "string" && el.className ? `.${el.className.trim().split(/\s+/).slice(0, 2).join(".")}` : "";
    const text = (el.getAttribute("aria-label") || el.innerText || el.value || "").trim().replace(/\s+/g, " ").slice(0, 30);
    return `${el.tagName.toLowerCase()}${id}${cls}${text ? ` "${text}"` : ""}`.slice(0, 90);
  };

  // ---- accessible names (a close approximation of the browser's own rule)
  const textOfIds = (ids) =>
    ids
      .split(/\s+/)
      .map((id) => document.getElementById(id))
      .filter(Boolean)
      .map((n) => (n.innerText || n.textContent || "").trim())
      .join(" ")
      .trim();
  const nameOf = (el) => {
    const labelled = el.getAttribute("aria-labelledby");
    if (labelled && textOfIds(labelled)) return textOfIds(labelled);
    const aria = (el.getAttribute("aria-label") || "").trim();
    if (aria) return aria;
    if (el.labels && el.labels.length) {
      const fromLabel = [...el.labels].map((l) => (l.innerText || "").trim()).join(" ").trim();
      if (fromLabel) return fromLabel;
    }
    if (el.tagName === "INPUT" && ["button", "submit", "reset"].includes(el.type) && el.value) return el.value;
    const inner = (el.innerText || el.textContent || "").trim();
    if (inner) return inner;
    const img = el.querySelector("img[alt]");
    if (img && img.getAttribute("alt").trim()) return img.getAttribute("alt").trim();
    const svgTitle = el.querySelector("svg title");
    if (svgTitle && svgTitle.textContent.trim()) return svgTitle.textContent.trim();
    return (el.getAttribute("title") || "").trim();
  };
  const interactive = [
    ...document.querySelectorAll(
      'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="switch"], [role="checkbox"], [role="tab"], [role="menuitem"], [role="slider"], [role="radio"], [role="combobox"], [role="textbox"], [role="option"]',
    ),
  ].filter(visible);
  const names = interactive.filter((el) => !nameOf(el)).map(describe);

  // ---- images
  const images = [...document.querySelectorAll("img")].filter((el) => visible(el) && !el.hasAttribute("alt")).map(describe);

  // ---- duplicate ids
  const seen = new Map();
  for (const el of document.querySelectorAll("[id]")) seen.set(el.id, (seen.get(el.id) || 0) + 1);
  const ids = [...seen].filter(([, count]) => count > 1).map(([id, count]) => `${id} x${count}`);

  // ---- headings
  const headings = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter(visible).map((h) => Number(h.tagName[1]));
  const headingProblems = [];
  if (!headings.includes(1)) headingProblems.push("no h1");
  if (headings.filter((level) => level === 1).length > 1) headingProblems.push("more than one h1");
  headings.forEach((level, index) => {
    if (index > 0 && level > headings[index - 1] + 1) headingProblems.push(`h${headings[index - 1]} then h${level}`);
  });

  // ---- landmarks and document
  const landmarks = [];
  const mains = document.querySelectorAll("main, [role=main]").length;
  if (mains !== 1) landmarks.push(`${mains} main landmarks`);
  if (!document.title.trim()) landmarks.push("no page title");
  if (!document.documentElement.lang) landmarks.push("no page language");

  // ---- target size
  /** What a finger or pointer really hits: a box with a label is hit by pressing its label; a bare text field sits in a taller box. */
  const targetBox = (el) => {
    if (el.tagName === "INPUT" && ["checkbox", "radio"].includes(el.type) && el.labels && el.labels[0]) return el.labels[0].getBoundingClientRect();
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") {
      const parent = el.parentElement ? el.parentElement.getBoundingClientRect() : null;
      if (parent && parent.height >= 24) return parent;
    }
    return el.getBoundingClientRect();
  };
  const targets = interactive
    .filter((el) => !(el.tagName === "A" && getComputedStyle(el).display === "inline"))
    .filter((el) => {
      const rect = targetBox(el);
      return rect.width < 24 || rect.height < 24;
    })
    .map((el) => `${describe(el)} ${Math.round(targetBox(el).width)}x${Math.round(targetBox(el).height)}`);

  // ---- colour helpers
  const parse = (value) => {
    const rgb = value.match(/rgba?\(([^)]+)\)/);
    if (rgb) {
      const parts = rgb[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] === undefined || Number.isNaN(parts[3]) ? 1 : parts[3] };
    }
    // The browser writes mixed colours as color(srgb 0.1 0.2 0.3 / 0.5).
    const srgb = value.match(/color\(srgb ([^)]+)\)/);
    if (srgb) {
      const parts = srgb[1].split(/[ /]+/).filter(Boolean).map(Number);
      return { r: parts[0] * 255, g: parts[1] * 255, b: parts[2] * 255, a: parts[3] === undefined || Number.isNaN(parts[3]) ? 1 : parts[3] };
    }
    return null;
  };
  const over = (top, under) => ({
    r: top.r * top.a + under.r * (1 - top.a),
    g: top.g * top.a + under.g * (1 - top.a),
    b: top.b * top.a + under.b * (1 - top.a),
    a: 1,
  });
  const luminance = ({ r, g, b }) => {
    const f = (c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const rootBg = () => {
    const bodyBg = parse(getComputedStyle(document.body).backgroundColor);
    const htmlBg = parse(getComputedStyle(document.documentElement).backgroundColor);
    const pick = [bodyBg, htmlBg].find((c) => c && c.a > 0.95);
    if (pick) return pick;
    return document.documentElement.getAttribute("data-theme") === "light" ? { r: 243, g: 247, b: 250, a: 1 } : { r: 8, g: 14, b: 19, a: 1 };
  };
  /** The colour(s) a gradient is made of (every stop), or null if it cannot be read (a picture, an unknown colour format). */
  const gradientStops = (image) => {
    if (/url\(/.test(image)) return null;
    const stops = [...image.matchAll(/rgba?\([^)]*\)|color\(srgb [^)]*\)/g)].map((m) => parse(m[0])).filter(Boolean);
    return stops.length ? stops : null;
  };
  /**
   * The colours that can be behind an element: one for a plain background, one per colour stop for a
   * gradient (so the judgement uses the worst stop). Null when a picture or an unreadable colour is in the way.
   */
  const behind = (el) => {
    const chain = [];
    for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
      const style = getComputedStyle(node);
      const bg = parse(style.backgroundColor);
      const image = style.backgroundImage && style.backgroundImage !== "none" ? style.backgroundImage : null;
      chain.push({ bg, image });
      if (!image && bg && bg.a >= 0.95) break;
    }
    let variants = [rootBg()];
    for (const { bg, image } of chain.reverse()) {
      if (bg && bg.a > 0) variants = variants.map((base) => over(bg, base));
      if (image) {
        const stops = gradientStops(image);
        if (!stops) return null;
        variants = variants.flatMap((base) => stops.map((stop) => over(stop, base))).slice(0, 24);
      }
    }
    return variants;
  };
  const worstRatio = (fg, backgrounds) => Math.min(...backgrounds.map((bg) => ratio(over(fg, bg), bg)));

  /** Text drawn over a picture, a video or a canvas (cover art with a title on it): a script cannot judge it. */
  const overPicture = (el) => {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let scope = el.parentElement;
    for (let depth = 0; scope && depth < 6; depth += 1, scope = scope.parentElement) {
      for (const media of scope.querySelectorAll("img, video, canvas, svg")) {
        if (media.contains(el) || !visible(media)) continue;
        const box = media.getBoundingClientRect();
        if (media.tagName === "svg" && (box.width < 60 || box.height < 60)) continue; // an icon, not artwork
        if (cx >= box.left && cx <= box.right && cy >= box.top && cy <= box.bottom) return true;
      }
    }
    return false;
  };

  // ---- text contrast
  const contrast = [];
  const skipped = { text: 0, controls: 0, picture: 0 };
  const seenText = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = (node.nodeValue || "").trim();
    const el = node.parentElement;
    if (!text || !el || !visible(el) || ["SCRIPT", "STYLE", "NOSCRIPT"].includes(el.tagName)) continue;
    // A control that is switched off is exempt from contrast rules (WCAG 1.4.3 and 1.4.11).
    if (el.closest("button:disabled, [aria-disabled='true'], input:disabled, [disabled]")) continue;
    if (overPicture(el)) {
      skipped.picture += 1;
      continue;
    }
    const style = getComputedStyle(el);
    const fg = parse(style.color);
    const bg = behind(el);
    // Transparent text is a gradient or picture showing through a clip: it cannot be judged here.
    if (!fg || !bg || fg.a === 0) {
      skipped.text += 1;
      continue;
    }
    const size = parseFloat(style.fontSize);
    const bold = Number(style.fontWeight) >= 700;
    const large = size >= 24 || (size >= 18.66 && bold);
    const value = worstRatio({ ...fg, a: fg.a * Number(style.opacity) }, bg);
    const need = large ? 3 : 4.5;
    if (value < need) {
      const key = `${style.color}|${Math.round(value * 10)}|${el.tagName}`;
      if (!seenText.has(key)) {
        seenText.add(key);
        contrast.push(`${value.toFixed(2)}:1 (needs ${need}) ${describe(el)} ${style.color}`);
      }
    }
  }

  // ---- form controls: edge or fill against what is behind
  const controls = [];
  for (const el of document.querySelectorAll('input:not([type="hidden"]), select, textarea, [role="switch"], [role="checkbox"], [role="slider"]')) {
    if (!visible(el) || el.disabled || el.getAttribute("aria-disabled") === "true") continue;
    const parentBg = behind(el.parentElement || el);
    if (!parentBg) {
      skipped.controls += 1;
      continue;
    }
    /** How well a box stands out from what is behind it: its edge, or its fill (every gradient stop counted). */
    const standout = (box, backgrounds) => {
      const boxStyle = getComputedStyle(box);
      const border = parse(boxStyle.borderTopColor);
      const hasBorder = parseFloat(boxStyle.borderTopWidth) >= 1 && boxStyle.borderTopStyle !== "none" && border && border.a > 0;
      const fill = parse(boxStyle.backgroundColor);
      const stops = boxStyle.backgroundImage && boxStyle.backgroundImage !== "none" ? gradientStops(boxStyle.backgroundImage) : null;
      const edge = hasBorder ? worstRatio(border, backgrounds) : 0;
      const fillRatio = fill && fill.a > 0.3 ? worstRatio(fill, backgrounds) : 0;
      const gradientRatio = stops ? Math.min(...stops.map((stop) => worstRatio(stop, backgrounds))) : 0;
      return Math.max(edge, fillRatio, gradientRatio);
    };
    let best = standout(el, parentBg);
    if (best === 0) {
      // A bare field inside a styled wrapper (the wrapper draws the box): judge the wrapper.
      let wrapper = el.parentElement;
      for (let depth = 0; wrapper && depth < 3 && best === 0; depth += 1, wrapper = wrapper.parentElement) {
        const outside = wrapper.parentElement ? behind(wrapper.parentElement) : null;
        if (outside) best = standout(wrapper, outside);
      }
    }
    if (best < 3 && !(el.type === "range")) controls.push(`${best.toFixed(2)}:1 ${describe(el)}`);
  }

  // ---- motion
  const animations = document.getAnimations();
  const motion = { running: animations.filter((a) => a.playState === "running").length, total: animations.length };

  return {
    path: location.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "<id>"),
    counts: { interactive: interactive.length, headings: headings.length },
    names,
    images,
    ids,
    headings: headingProblems,
    landmarks,
    targets,
    contrast,
    controls,
    skipped,
    motion,
  };
}
