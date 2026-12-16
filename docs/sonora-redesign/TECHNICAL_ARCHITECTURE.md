# Technical plan for the 3D layer

Stage 1 design. It adds to [the app's architecture](../TECHNICAL_ARCHITECTURE.md); it does not replace it. Written before the code; "Where it lives" below describes what was built.

## The one rule

**3D presentation never talks to the database.** It receives plain data and reports intentions ("focus this room", "join"). The app's existing loaders and actions do the rest.

```
Supabase ─ RLS ─► existing loaders and actions          (src/lib/rooms, src/features/live-rooms)
                        │
                  adapters (pure, tested)                src/features/universe/adapters
                        │  RoomScene[], Person[]
          ┌─────────────┴─────────────┐
   page content (list, panel)     3D scene               src/components/three/universe
          └───── onFocus / onJoin ────┘
```

```ts
interface RoomScene {
  id: string;
  name: string;
  description: string | null;
  category: "Music" | "Chill" | "Party" | "Focus" | "Gaming";
  identity: "midnight" | "pulse" | "lounge";   // derived, visual only
  coverUrl: string | null;
  people: ScenePerson[];                        // only people this viewer may see
  members: number | null;                       // null = unknown, never 0 by default
  capacity: number | null;
  listeningNow: number | null;
  isMember: boolean;
  example: boolean;                             // true = design example, label it
}
interface ScenePerson {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
  role: "host" | "co_host" | "member";
  online: boolean | null;                       // null = the viewer cannot know
  friend: boolean;
}
```

A current track is deliberately **not** in this type: it belongs to the room page, where the player is.

## Modules

| Module (from the brief) | Job | Side |
| --- | --- | --- |
| `SocialUniverse` | Lays out rooms and stations | 3D |
| `ScrollExperience` | Page sections and scroll progress | page |
| `CameraController` | Spline, damping, parallax | 3D |
| `RoomSceneManager` | What is mounted, visible, released | 3D |
| `RoomRenderer`, `RoomEnvironment` | One room of an identity | 3D |
| `MusicCore`, `SoundWaveRenderer` | Centre sculpture and ambient motion | 3D |
| `ListenerAvatar`, `AvatarOrbitSystem` | Figures and the circle | 3D |
| `LightingSystem`, `MaterialLibrary` | Shared lights and materials | 3D |
| `AssetManager` | Manifest, loading, release, budgets | 3D |
| `InteractionManager` | Hover, focus, tap, drag as one state | both |
| `CustomCursor` | The follower ring | page |
| `RoomPreview` | Information and profile panels | page |

Start with fewer files than rows; split when a file earns it.

## Libraries

| Need | Choice | Why |
| --- | --- | --- |
| 3D | `three`, React Three Fiber, Drei (installed) | already used; import Drei pieces one by one |
| Scroll and panel motion | `motion` (installed) | covers scroll progress and springs |
| Camera | own damped spline (small, testable) | no library needed |
| GSAP and ScrollTrigger | **not added** | would be a second animation system and more weight for nothing we lack |
| Shaders | a few small GLSL pieces (rim light, ring ripple) | only where materials cannot do it |
| State | React context and `useSyncExternalStore` | no new dependency |

## Where it lives (built in Stage 2)

On the home page, replacing the headphones hero, as your Stage 2 brief asked (Stage 1 had proposed a separate, switched-off page).

| Folder | What is in it |
| --- | --- |
| `src/features/universe/` | the plain data types, the three example rooms, layout and camera maths, device levels, and `UniverseStage` (still picture, capability checks, pause button) |
| `src/components/three/universe/` | `universe-canvas`, `social-universe`, `camera-controller`, `lighting-system`, `materials`, `textures`, `music-core`, `sound-wave-rings`, `particle-field`, `connection-trails`, `atmosphere`, `bloom`, `rooms/`, `avatars/`, `artwork/` |
| `public/universe/` | the two still pictures, made by `scripts/capture-universe-stills.mjs` |

A scene manager that mounts and releases rooms is not needed with three rooms; it comes with the camera journey.

Two things learned while building it: the scene is **built in small steps and its shaders are prepared before the first frame** (without this the page froze for a third of a second), and the canvas is **remade each time you return to the page**, because Next.js keeps left pages alive but stops their effects.

## Risks

| Risk | Effect | Plan |
| --- | --- | --- |
| Frame rate and start-up hitch | the headline idea feels sluggish | budgets from day one; prepare shaders gradually; quality levels |
| Provider rules (artwork, player, visuals) | the app could lose API access | flat attributed artwork, player untouched, ambient motion only; **ask Spotify before launch** if unsure |
| Privacy: more people shown more vividly | a blocked or private person appears | adapters only pass what the viewer may see; fix the two issues in the audit; test with two accounts |
| Next.js keeps hidden pages alive | a canvas keeps rendering or keeps stale state (we have been bitten by hidden pages before) | pause on hidden; test back and forward navigation |
| Too many 3D contexts | scenes go black | one canvas per page; the sign-in accent stays separate |
| Decoders fetched from third parties | privacy and policy breach | Meshopt, self-hosted files only |
| "Photorealistic" expectations | live 3D looks less rich than concept art | judge Stage 2 by a real running room early; use rendered stills where richness matters |
| Art direction done by code | it looks generic | agree one finished room (A) before building the other two |
| No signed-in live testing exists | real-room views may be wrong in production | needs a second account or a test project |

## Testing

Pure logic (identity choice, adapters, camera path, device level) by unit tests; privacy by adapter tests that feed hidden people and expect nothing; keyboard, reduced motion, fallback and phone by browser tests; speed by `perf:lab`.
