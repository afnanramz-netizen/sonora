import type { ReactNode } from "react";

import { Bullets, DocLink, SupportEmail } from "../components/legal-document";

export const guidelinesIntro =
  "SONORA is for listening to music with friends. These guidelines keep it a good place to do that.";

export const guidelinesSections: readonly { id: string; title: string; body: ReactNode }[] = [
  {
    id: "be-kind",
    title: "Be kind",
    body: (
      <Bullets
        items={[
          "Treat people the way you would want to be treated in a room together.",
          "Disagree about music as much as you like. Do not attack people for who they are, or for their taste.",
          "No harassment, bullying, threats, or hate against people for their race, religion, gender, sexuality, disability, nationality or anything similar.",
          "Leave people alone when they ask you to. Block them if you need to; they are not told.",
        ]}
      />
    ),
  },
  {
    id: "keep-safe",
    title: "Keep people safe",
    body: (
      <Bullets
        items={[
          "Do not share other people's private information (addresses, phone numbers, photos, messages) without their say-so.",
          "Do not share sexual content, graphic violence or anything illegal. Sexual content involving anyone under 18 is never allowed and is reported to the authorities.",
          "Do not pretend to be someone else, and do not run scams or spam.",
          "If you are in danger or someone else is, contact your local emergency services first. SONORA cannot respond to emergencies.",
        ]}
      />
    ),
  },
  {
    id: "rooms-and-voice",
    title: "In rooms, voice calls and screen sharing",
    body: (
      <Bullets
        items={[
          "Hosts decide what their room is for. Respect the room's name, description and rules.",
          "Do not record other people's voice or screen without their knowledge.",
          "On screen share, check what is visible before you start: notifications, tabs, messages and other people's details can show up.",
          "Other people in a voice call can see your network (IP) address; this is how browsers connect.",
          "Do not play music at or around people who have asked you to stop.",
        ]}
      />
    ),
  },
  {
    id: "music-and-copyright",
    title: "Music and files",
    body: (
      <>
        <Bullets
          items={[
            "SONORA does not host music. Do not upload music, video or other files you do not have the right to share.",
            <>
              Report copyright problems as described on the <DocLink href="/copyright">Copyright and music</DocLink> page.
            </>,
          ]}
        />
      </>
    ),
  },
  {
    id: "report",
    title: "If something is wrong",
    body: (
      <>
        <Bullets
          items={[
            "Use Report on a room, a person's profile, or a message. Tell us what happened in a few words. A person reads every report.",
            "Use Block on someone you do not want to hear from. They are not told.",
            "Room hosts and moderators can remove people and messages from their rooms.",
          ]}
        />
        <p>
          You can also write to <SupportEmail />.
        </p>
      </>
    ),
  },
  {
    id: "what-happens",
    title: "What happens when the rules are broken",
    body: (
      <>
        <p>Depending on how serious it is, SONORA may:</p>
        <Bullets
          items={[
            "remove a message, a picture or a room;",
            "warn the person;",
            "limit what an account can do, suspend it for a while, or delete it;",
            "report serious or illegal behaviour to the authorities where the law requires or allows it.",
          ]}
        />
        <p>
          Reports are read by a person, not decided by a machine. You can ask for a decision to be looked at again by writing to{" "}
          <SupportEmail />. More in the <DocLink href="/terms">Terms of Service</DocLink>.
        </p>
      </>
    ),
  },
];
