# People in the rooms

Stage 1 design.

## The presence figure

A smooth, faceless, sculpted figure in smoked glass and satin metal (realistic material, no invented likeness), about 1.1 units tall. Above its shoulders floats a small disc with the person's **real profile picture**, or their initial. Three poses (standing, relaxed, seated); one mesh, drawn many times at little cost.

SONORA never gives a person a face, body type, gender or clothing they did not choose.

**Own light:** a rim colour from the person's id, kept inside two families (cool 185–220°, warm 30–45°) so a room never turns into a rainbow. It is decoration, not information.

## Who gets a figure

| Where | Full figures | Anonymous lights | Never |
| --- | --- | --- | --- |
| Public page | example figures, no pictures or names | — | real people |
| Room seen from outside | host, moderators, friends the app says are there | one small light per "listening now", up to 12, then "+N" | other members |
| Inside the room | members, those online lit, up to 12 | the rest as small lights in an outer ring, with a full list on the page | — |

"Member" and "online" are different facts. Offline members are dim and are never counted as listening.

## Placing and movement

- Even spacing on a circle (radius 2.2); host at the far side facing you; then by join time, so figures do not jump when someone arrives.
- A newcomer fades in at their place; others slide to make room over 600 ms.
- The circle turns very slowly (one turn in about 5 minutes) and **stops while you point at anyone**. No turning with reduced motion.
- In a room seen from outside, up to 6 figures; on tablet 6; on phones they are part of the still picture.

## Trails and connections

- Every figure has one thin trail to the core: everyone is connected through the music.
- A second, brighter trail joins **you and your friends** when both are in the room.
- **No lines between other people.** The app does not tell you who is friends with whom, and the picture must not suggest it.

## Pointing at someone

The figure steps 0.4 units forward and grows 6%, its trail brightens, and a small **profile preview** appears:

| Line | Rule |
| --- | --- |
| Picture, display name, @username | as `get_profile` returns them |
| Host, co-host or member | from the room |
| In the room now | inside the room only |
| Friend | from your own friend list |
| **View profile** | `/u/[username]`, which applies their privacy settings |

Not shown: listening history, activity, favourites, or anything the person's settings hide. If the profile cannot be read (for example after a block), the preview says "Profile not available" and shows nothing else.

The same preview opens with **keyboard focus** (Tab moves around the circle, Enter opens the profile, Escape closes) and with a **tap** (first tap previews, the button opens). A plain list of the same people sits on the page for screen readers.

## Mouse behaviour in general

Listed in [CAMERA_AND_SCROLL_ARCHITECTURE.md](CAMERA_AND_SCROLL_ARCHITECTURE.md). One rule belongs here: the cursor ring, magnetic pull and previews are **switched off over a video player**, because nothing may sit in front of it.

## One decision for you

This design answers "realistic human avatars" with **realistic materials and invented nothing**. The alternative, lifelike 3D people, would mean either inventing how your users look or asking each of them to build an avatar, plus a much heavier page. I recommend the figures.
