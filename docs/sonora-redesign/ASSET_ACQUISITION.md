# Assets: what is needed and where it may come from

Stage 1 plan. **No asset was downloaded or created.** Anything downloaded later needs your yes first (file, source, size), and its licence recorded in a credits file before it ships.

## Preferred order

1. **Draw it in code** (platforms, rings, light lines, shelves): no licence questions, tiny downloads.
2. **Model it in Blender** (available on this computer): presence figure, core sculptures, rendered stills. Our own work.
3. **CC0 libraries** (free for any use, no credit required): [Poly Haven](https://polyhaven.com) and [ambientCG](https://ambientcg.com) for textures and light maps. Check each item's page on the day.
4. **CC BY models:** only if nothing else fits; needs a visible credit.
5. **AI-generated models:** costs credits, uncertain look and licence. Only if you ask.

## Do not plan on

- **Ready Player Me avatars:** its public avatar service [shut down on 31 January 2026](https://techcrunch.com/2025/12/19/netflix-acquires-gaming-avatar-maker-ready-player-me/) after Netflix bought it.
- **Your six reference pictures:** unknown authors and licences. Mood only.
- **Album art as a stored asset:** it belongs to its owners. It is shown only as the provider delivers it, with attribution, never downloaded or turned into a texture.

## List for Stage 2

| Asset | How | Format and target |
| --- | --- | --- |
| Room platform kit, 3 identities | code, with Blender for curved pieces | GLB, Meshopt; ≤ 120 KB each |
| Presence figure, 1 mesh, 3 poses | Blender | GLB; ≤ 3,000 triangles; drawn as instances |
| Music cores, 3 | code (sphere, rings, disc) | none |
| Abstract sleeves for the gallery | code (SONORA's own patterns) | generated at run time |
| Library shelf | code, instanced | none |
| Brushed-metal and fabric normal maps | CC0 | KTX2, 512 px |
| Station stills (7), for phones and fallbacks | rendered in Blender or captured from the scene | AVIF with WebP fallback, 800 and 1600 px wide, ≤ 90 / 180 KB |
| Fonts | already in the app | Instrument Serif, Manrope (open licences) |

## Delivery rules

- **Self-host everything**, including the Draco or KTX2 decoders. The 3D helper library fetches decoders from a Google address by default, which would send visitors to a third party and trip the site's browser-security policy. Prefer Meshopt compression, which needs no download.
- One manifest (`AssetManager`) lists every asset with its station, size and licence; a test fails if a file is not listed or is over budget.
