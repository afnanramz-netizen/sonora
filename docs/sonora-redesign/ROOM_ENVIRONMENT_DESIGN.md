# Room environments

Stage 1 design. The three named rooms are **visual examples, not real rooms or real people.**

## Anatomy of a room

A room is a small piece of architecture, about 6 units across, with no walls facing the viewer.

```
          . . orbit ring (light) . .
       (figure)    trails     (figure)
    (figure)      [ CORE ]        (figure)
       (figure)               (figure)
    ═════════ platform (titanium rim) ═════════
                 room name, below
```

| Part | Purpose | Data |
| --- | --- | --- |
| Platform | The silhouette and identity | identity |
| Music core | The centre everyone faces; SONORA's own sculpture | playing or not |
| Circle | Where presence figures stand | people the viewer may see |
| Trails | Thin light from each figure to the core | — |
| Cover panel | The room's own cover picture, standing flat to the camera | host's cover or gradient |
| Orbit ring | One line of light; its speed is the room's mood | identity |

## The three examples

| | A. Midnight Sessions | B. Electronic Pulse | C. Acoustic Lounge |
| --- | --- | --- | --- |
| **Silhouette** | A single round black mirror disc with one tall thin ring | Stepped concentric rings, open in the middle, two vertical light masts | A low half-circle of seating under a curved canopy |
| **Core** | Mirror sphere, one orbit line | Stacked rings that ripple | Low disc with slow concentric lines |
| **Figures** | 5, evenly spaced, still | 8, in a full circle | 4, seated, closer together |
| **Light** | Silver, one high side key | Cyan from two sides, rising particles | Warm metal from low left |
| **Motion** | 14 s period | 4 s period | 20 s period |
| **Sound of the words** | "Late and unhurried" | "Loud, bright, together" | "Small and close" |

## Giving a real room a look

Real rooms have no mood field, so the look is **derived from what they do have**, visual only, with no database change:

1. A tag wins: `acoustic`, `lofi`, `jazz` → Lounge; `electronic`, `house`, `techno`, `dance` → Pulse; `night`, `ambient`, `sleep` → Midnight.
2. Otherwise the category: Party or Gaming → Pulse; Chill → Lounge; Focus or Music → Midnight.
3. Small differences (ring tilt, figure spacing) come from the room id, so a room always looks the same.

A later migration could let hosts choose. That is not needed for Stage 2.

## States

| State | Look | Words |
| --- | --- | --- |
| Listening now ≥ 1 | core lit, ring moving, lights in the circle | "3 listening now" |
| Nobody listening | core dim, ring slow | "Quiet right now" |
| Full | ring closed and steady | "Full" (no Join) |
| You are a member | a marker of your own figure | "Open room" |
| Private, you are a member | a thin closed rim | "Private" |
| Closed | not shown in the universe | — |

Private rooms you do not belong to are never drawn.

## Hover, focus and tap (one behaviour, three inputs)

The room moves 0.6 units toward you, its key light rises 35%, figures grow 8% and turn slightly inward, the cover faces you, trails brighten one after another, and the **information panel** opens beside it.

## The information panel

A normal page panel on top of the canvas (not drawn in 3D), so it is readable and accessible.

| Line | Source | If missing |
| --- | --- | --- |
| Name | room | — |
| Description | room | line hidden |
| Category and tags | room | — |
| Host (and moderators) | `discover_rooms` | — |
| "12 members, up to 20" | `discover_rooms` | — |
| "3 listening now" | `discover_rooms` | "Quiet right now" |
| "Aisha and Sam are here" (friends) | `friends_here` | line hidden |
| Now playing | **only when you are inside** | "Join to hear what is playing" |
| **Join room** / **Open room** | existing `joinRoomAction`, `/rooms/[roomId]` | |

Names in the example above are placeholders for the layout, never shown as data.

**Clicking a room never joins it.** It focuses the room; joining is the button. A member's button goes straight to `/rooms/[roomId]`; invite links keep using `/rooms/join/[code]`.

## Public page versus the app

On the public page the three example rooms carry a visible **"Example room"** label, have no counts or names, and the button says "Create your own room".

## Music and artwork rules (they shape the design)

- **YouTube:** nothing may be drawn over the player or its controls; it must be at least 200 × 200 and visible to play ([rules](https://developers.google.com/youtube/terms/required-minimum-functionality)). So it stays a normal page element beside or below the scene. It is never a texture, and panels, toasts and the custom cursor stay off it.
- **Spotify:** artwork must not be cropped, distorted, animated, blurred or overlaid; it needs rounded corners, the Spotify mark and a link back; and Spotify content should have its own row, not sit beside similar services ([guidelines](https://developer.spotify.com/documentation/design)). So it is shown flat, on a panel, never tilted in 3D.
- **Spotify and visuals:** its [developer policy](https://developer.spotify.com/partner/documentation/policy) forbids synchronising recordings with visual media. Room animation therefore runs on its own clock and never follows a Spotify track.
