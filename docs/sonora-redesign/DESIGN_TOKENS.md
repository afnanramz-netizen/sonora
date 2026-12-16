# Design tokens

Proposed in Stage 1, added in Stage 2 under `.universe` in `src/app/globals.css`, used only by the universe. **No existing token was changed**, so other pages look as before. Inside `.universe` the usual names (`--ink`, `--accent`, `--btn-bg` and so on) take these values.

## Colour

| Token | Value | Use |
| --- | --- | --- |
| `--u-obsidian` | `#05080D` | The void behind everything; ink on cyan buttons |
| `--u-deep` | `#0A111A` | Page sections, fog colour |
| `--u-midnight` | `#101B27` | Panels, the room information panel |
| `--u-raised` | `#172535` | Raised items inside a panel (added: the brief's set needs a fourth step) |
| `--u-cyan` | `#75D8ED` | The one accent: primary action, live state, light trails |
| `--u-silver` | `#B7C8D4` | Secondary text, metal edges |
| `--u-white` | `#F0F4F6` | Headlines and body text |
| `--u-muted` | `#8497A6` | Small labels (added) |
| `--u-edge` | `#607789` | Edges of fields and controls (added) |
| `--u-line` | `#22344A` | Decorative dividers only (added) |
| `--u-warm` | `#D9C3A5` | Warm metal light and text in the Acoustic Lounge only (added) |

### Readability, calculated (WCAG contrast; text needs 4.5, control edges 3)

| Colour on | Obsidian | Deep | Midnight | Raised |
| --- | --- | --- | --- | --- |
| White | 18.1 | 17.1 | 15.7 | 14.0 |
| Silver | 11.7 | 11.0 | 10.1 | 9.0 |
| Cyan | 12.2 | 11.6 | 10.6 | 9.5 |
| Muted | 6.7 | 6.3 | 5.8 | 5.1 |
| Warm | 11.8 | 11.1 | 10.2 | 9.1 |
| Edge (needs 3) | 4.3 | 4.1 | 3.7 | 3.3 |
| Line (decoration only) | 1.6 | 1.5 | 1.4 | 1.2 |

**Rule:** a cyan button takes **obsidian text (12.2)**. White text on cyan is 1.5 and unreadable.

These values are calculated from the flat colours. Text over a moving 3D scene must sit on a panel or a scrim; contrast over the live picture cannot be guaranteed by a token.

### How this differs from today

Today's theme ("Arctic Glass × Liquid Chrome", `src/app/globals.css`) uses `#080E13`, surfaces around `#172733`, accent `#6DAEC8`, and has a **light theme** as well. The new set is darker, cooler and more contrasted. **Decision for Stage 2:** the universe is dark-only; the rest of the app keeps its two themes until the new direction is approved.

## Type

| Token | Font | Size (desktop / phone) | Line |
| --- | --- | --- | --- |
| Display | Instrument Serif | 88 / 46 px | 0.98 |
| Title | Instrument Serif | 52 / 34 px | 1.05 |
| Room name | Instrument Serif | 30 / 26 px | 1.1 |
| Body | Manrope 400 | 17 / 16 px | 1.6 |
| Interface | Manrope 600 | 14 px | 1.4 |
| Label | Manrope 600, tracked 0.04em | 12 px | 1.3 |

Serif for headlines and room names only; everything you click or read at length is Manrope.

## Space, shape, motion

| Group | Values |
| --- | --- |
| Spacing | 4, 8, 12, 16, 24, 32, 48, 72, 112 px |
| Radius | controls 10 px, panels 16 px, pills fully round |
| Panel | solid `--u-midnight` at 92%, 1 px `--u-line`, **no blur** (blur over a live 3D canvas is expensive) |
| Ease, standard | `cubic-bezier(0.22, 1, 0.36, 1)` |
| Ease, camera | exponential damping, half-life 180 ms |
| Durations | hover 180 ms; room focus 450 ms; panel 260 ms; station change follows the scroll |
| Reduced motion | durations 0 to 120 ms, cross-fades instead of movement |

**Provider colours are not tokens.** Spotify and YouTube marks keep their official colours and files (`public/brand/spotify/`).
