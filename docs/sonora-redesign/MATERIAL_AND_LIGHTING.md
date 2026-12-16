# Materials and lighting

Stage 1 specification for Stage 2. The values are **starting points to be tuned by eye**, not measured results.

## Material library

All materials are created once in a `MaterialLibrary` and shared, which keeps both memory and shader compile time down.

| Material | Three.js type | metalness / roughness | Extra | Where |
| --- | --- | --- | --- | --- |
| Brushed titanium | Physical | 1.0 / 0.38 | anisotropy 0.6, brushed normal map 512 px | Platform rims, structural arcs |
| Polished chrome | Physical | 1.0 / 0.06 | environment intensity 1.1 | Music core ring, one accent per room |
| Matte black | Standard | 0.0 / 0.85 | colour `#07090C` | Floors, backs, anything that should recede |
| Satin aluminium | Standard | 0.9 / 0.45 | colour `#B7C8D4` | Rails, seating frames |
| Smoked glass | Physical | 0.0 / 0.12 | opacity 0.35, thin, **no real transmission** | Curved screens. True transmission re-renders the scene and is too costly |
| Woven fabric | Standard | 0.0 / 0.95 | sheen via Physical on desktop only | Lounge seating |
| Light line | Basic (unlit) | — | colour from the room's light | Floor traces, orbit ring, trails |
| Presence glass | Physical | 0.1 / 0.25 | soft rim from fresnel in the shader | Listener figures |

## Lighting rig (per room)

| Light | Role | Desktop | Tablet / phone |
| --- | --- | --- | --- |
| Key | Shapes the room, from above and one side | 1 directional | 1 directional |
| Rim | Separates the room from the dark, from behind | 1 spot or a lightformer | baked into the environment |
| Fill | Very low, keeps shadows from going black | hemisphere | hemisphere |
| Reflections | What the metal mirrors | a small studio of light panels (drei `Lightformer`, already used today; **nothing is downloaded**) | same, lower resolution |
| Core glow | The music's own light | 1 point light, no shadows | emissive only |
| Contact shadow | Grounds figures on the floor | one soft blob texture | same |

**No real-time shadow maps.** Contact shadows are pictures on the floor: they look right and cost almost nothing.

## Atmosphere

- **Fog:** exponential, colour `--u-deep`, so far rooms fade instead of popping.
- **Volumetric light:** faked with a few soft additive cones and planes. No true volumetric rendering.
- **Particles:** one instanced or points system per visible room, at most 600 on desktop, 150 on tablet, none with reduced motion.
- **Bloom:** off by default. If added, desktop only, very low, and only for light lines. It is the quickest way to look like neon.

## The three room identities

| | **A. Midnight Sessions** | **B. Electronic Pulse** | **C. Acoustic Lounge** |
| --- | --- | --- | --- |
| Feeling | Late, calm, reflective | Alive, rhythmic | Close, warm |
| Key light | Cool silver `#C9D6E2`, low, from high left | Cyan `#75D8ED`, higher, from two sides | Warm metal `#D9C3A5`, low, from the side |
| Rim | Thin silver | Bright cyan | Amber-silver |
| Main metal | Polished chrome, black floor mirror-like | Brushed titanium and chrome | Satin aluminium and fabric |
| Core | Mirror sphere with one orbit ring | Stack of thin rings that ripple | Low disc with slow concentric lines |
| Particles | Slow dust, few | Rhythmic, rising | Almost none |
| Motion period | 14 s | 4 s | 20 s |

**About "rhythm":** SONORA cannot read the sound itself (the YouTube and Spotify players give no audio data, and Spotify's rules forbid tying its recordings to visuals). Pulses and waves are **ambient motion that belongs to the room**, on a fixed tempo. They must never be described as reacting to the music.
