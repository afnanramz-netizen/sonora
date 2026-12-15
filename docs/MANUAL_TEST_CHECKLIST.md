# SONORA: manual test checklist

Written 2026-12-15 (Phase 12C). **The things a script cannot judge.** Two or three real people, a phone each, and an hour. Do it on the **test project** if you have one, otherwise only with friends who know SONORA is early access. Tick, date and initial each line; write what you saw when it fails, in your own words. Nothing here has been run yet.

## A. Two people, two devices

| # | Do this | Expect | Result |
| --- | --- | --- | --- |
| 1 | Both sign up and confirm by email (production) or without (test). | Both reach the dashboard. | |
| 2 | Add each other as friends. | A request arrives without reloading; accepting shows both as friends. | |
| 3 | Send private messages both ways, with an emoji, a sticker, a file under 25 MB. | Each arrives in about a second on the other device; the file opens. | |
| 4 | Report a message and a person. Read the report yourself in the dashboard ([MODERATION.md](MODERATION.md)). | One row each; the reported person sees nothing. | |
| 5 | Block someone, then unblock. | They are not told; they cannot find your profile while blocked. | |

## B. A room, music, voice

| # | Do this | Expect | Result |
| --- | --- | --- | --- |
| 6 | Create a **YouTube** room (private). Both join. Add a song by pasting a link. | Both hear the song start together, within a second or two. Pause, skip: both follow. | |
| 7 | Create a **Spotify** room. Each person signs in to their own Premium account. | Each hears music from their own account; the queue is shared; nothing is claimed to be in sync. | |
| 8 | Turn voice on in the room. Talk. | The other person hears you; the speaking ring moves; mute works. | |
| 9 | **On different networks** (one on home wifi, one on a mobile phone's data). | Voice connects. If it does not, that is the reason SONORA needs a TURN relay ([ENVIRONMENT_CHECKLIST.md](ENVIRONMENT_CHECKLIST.md)); write down which networks. | |
| 10 | Share a screen from a laptop; watch on a phone. | The phone sees it; stopping it removes it for the viewer. | |
| 11 | Leave the room with music and voice on; come back. | Music and voice resume; no sound is left running in a closed tab. | |

## C. Your account

| # | Do this | Expect | Result |
| --- | --- | --- | --- |
| 12 | Settings, Account, **Download my data**. Open the file. | Your own details, readable; none of the other person's words. | |
| 13 | Make a throw-away second account, give it a picture, a room and a message in your friend's room, then **Delete account**. | Signed out; the sign-in no longer works; its room is gone; your friend's room is fine; its picture address no longer shows a picture. | |
| 14 | Delete an account that is in a private conversation with someone. | The conversation is gone for both people, as the confirmation said. | |

## D. Phones and browsers

| # | Do this | Expect | Result |
| --- | --- | --- | --- |
| 15 | The home page, sign-in, a room and settings on an iPhone (Safari) and an Android phone (Chrome). | Nothing sideways, nothing hidden behind the keyboard, buttons easy to press. | |
| 16 | The same on a laptop in **Safari** and **Firefox** (the automated tests use only Chromium). | Same as Chrome; write what differs. | |
| 17 | Turn on the phone's **text size** to large; and the browser zoom to 200%. | Still readable and usable. | |
| 18 | **VoiceOver** (Mac, Cmd+F5) or TalkBack: sign in, open a room, send a message. | You can do it without seeing the screen. Nobody has done this yet. | |
| 19 | Slow network: browser dev tools, Network, "Slow 4G". | Pages show something useful quickly; nothing breaks silently. | |
| 19b | On a normal laptop in Chrome: open the home page, DevTools, **Lighthouse**, "Desktop", run three times. | Performance in the green; note the "Total Blocking Time" (the lab saw about 360 ms with the 3D hero; see [PHASE12D_PERFORMANCE_COMPATIBILITY.md](PHASE12D_PERFORMANCE_COMPATIBILITY.md)). | |
| 19c | The same on a phone (Lighthouse "Mobile"), and signed in: Home, a room, Messages. | Nothing blocked for long; the signed-in pages were never measured. | |
| 19d | After the Vercel region is set to Seoul: `curl -s -D - -o /dev/null https://<your address>/api/health/ready` | `x-vercel-id` shows `icn1`; the answer is well under 345 ms. | |

## E. Email (production only, after a custom sender exists)

| # | Do this | Expect | Result |
| --- | --- | --- | --- |
| 20 | Sign up with a Gmail and an Outlook address. | The confirmation arrives within a minute, not in spam, link works. | |
| 21 | "Forgot your password". | The reset arrives; the link opens the new-password page; the old password stops working. | |

## F. Before announcing

| # | Check | Result |
| --- | --- | --- |
| 22 | [legal pages](../src/config/legal.ts): operator, country, support address, minimum age filled in; reviewed by a qualified person; `review: "reviewed"`. | |
| 23 | The support address receives a test email. | |
| 24 | Backups exist and **a restore has been rehearsed** ([BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) section 7). | |
| 25 | Two-step sign-in on GitHub, Vercel and Supabase; branch protection on `main`. | |
| 26 | You looked at the open reports today ([MODERATION.md](MODERATION.md)). | |
