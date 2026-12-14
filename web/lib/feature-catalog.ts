export type FeatureRequirement = "invite" | "hevy-connection" | "workout-reports";
export type FeatureIllustration =
  | "workout-report" | "grounded-coaching" | "write-approval" | "saved-chats" | "private-settings";

export type Feature = {
  id: string;
  title: string;
  summary: string;
  details: readonly string[];
  status: "new" | "available";
  requirements: readonly FeatureRequirement[];
  illustration?: FeatureIllustration;
  featured?: true;
};

export const FEATURE_REQUIREMENTS: Record<FeatureRequirement, { label: string; description: string }> = {
  invite: {
    label: "Nakama invitation",
    description: "Nakama is an invite-only beta. Sign in with your invited email; your Nakama account is separate from your Hevy login.",
  },
  "hevy-connection": {
    label: "Connected Hevy account",
    description: "Choose Connect Hevy in Nakama and approve access on Hevy's website. Existing API-key connections keep working; that alternative requires Hevy Pro.",
  },
  "workout-reports": {
    label: "Automatic workout reports",
    description: "Reports start enabled when you connect through Hevy approval. Turn them off or on in Nakama settings; no webhook copy-pasting is needed for this connection.",
  },
};

export const FEATURES: readonly Feature[] = [
  {
    id: "post-workout-reports",
    title: "A workout debrief that's in your corner",
    summary: "Save a workout in Hevy. Your Nakama celebrates what went well, keeps tougher days in perspective and gives you something to aim for next time.",
    details: [
      "Open with a warm, personal take that celebrates progress and keeps lower days in perspective. No grading, and no awkward questions about what went wrong.",
      "Get one or two next-time targets, like one more rep or a small step up in weight, based on your recent sessions. Exercise comparisons and charts follow.",
      "Tap Felt strong, Tough day or Plan my next session to keep talking, or reply in your own words.",
      "Revisit saved reports, with optional browser notifications on supported devices that lead with your highlight.",
    ],
    status: "new",
    requirements: ["invite", "hevy-connection", "workout-reports"],
    illustration: "workout-report",
    featured: true,
  },
  {
    id: "grounded-coaching",
    title: "Get coaching based on your actual training",
    summary: "Wondering what to aim for next? Ask questions with an AI companion that can use your Hevy history and saved training preferences.",
    details: [
      "Explore a plateau, talk through your progress or plan your next session.",
      "Your goals, experience, schedule and equipment give the conversation context.",
      "Get suggestions grounded in your recorded workouts, rather than retyping your history into a blank chat.",
    ],
    status: "available",
    requirements: ["invite", "hevy-connection"],
    illustration: "grounded-coaching",
  },
  {
    id: "write-approval",
    title: "Improve your routine. Stay in control.",
    summary: "Turn a conversation into a new or updated Hevy routine. Preview it the way Hevy will show it, then approve before anything changes.",
    details: [
      "Build a routine around your goals and the equipment you have.",
      "See exercises, sets, reps, weights in your units and rest timers before saving. Updates highlight new, changed and removed exercises.",
      "Approve or decline Hevy changes in chat. Nothing is changed without your go-ahead.",
    ],
    status: "available",
    requirements: ["invite", "hevy-connection"],
    illustration: "write-approval",
  },
  {
    id: "saved-chats",
    title: "Your training conversations, in one place",
    summary: "Your workout reports, coaching chats and saved drafts stay together, ready when you want to pick things up again.",
    details: [
      "Search saved chat names to find an earlier report or conversation.",
      "Rename or delete a chat straight from the list, without opening it.",
      "Return to your saved conversations and drafts across visits.",
      "Leave mid-answer and come back to the finished reply, with an optional notification. Reopening shows your recent chats right away.",
    ],
    status: "available",
    requirements: ["invite", "hevy-connection"],
    illustration: "saved-chats",
  },
  {
    id: "coach-memory",
    title: "A companion that remembers you",
    summary: "Turn on memory and Nakama keeps the goals, events and aches you mention, so later chats pick up where you left off.",
    details: [
      "Nakama tells you when it saves something, and you can see and remove every memory in Settings.",
      "Choose how Nakama talks to you: warm, direct or high energy.",
      "Add a short note about yourself that every coaching chat keeps in mind.",
    ],
    status: "new",
    requirements: ["invite", "hevy-connection"],
    illustration: "private-settings",
  },
  {
    id: "private-settings",
    title: "Built around your goals and preferences",
    summary: "Set your training context once, so you do not have to explain your goals and setup at the start of every coaching chat.",
    details: [
      "Save your goals, experience, training days, equipment and preferred weight units.",
      "Manage your own Hevy connection without sharing your Hevy password.",
    ],
    status: "available",
    requirements: ["invite"],
    illustration: "private-settings",
  },
];

export const FEATURE_LIMITATIONS: readonly string[] = [
  "Everyone can browse this page. Nakama is an invite-only beta and needs your approved Hevy connection. Account eligibility depends on Hevy.",
  "Reports cover new workouts received after connection, not historical backfill. Comparisons need enough recorded history and are not instant or guaranteed for every exercise.",
  "Existing API-key users keep their current connection and manual webhook setup. Moving those connections to Hevy approval is not available yet.",
  "Browser notifications are optional and require device support and permission. On iPhone, install Nakama on your Home Screen first. Report emails are not available.",
  "Reports and coaching reflect available training data. They are not medical assessments or guarantees of progress.",
];

export const FEATURE_RELIABILITY = [
  {
    title: "Your data and AI coaching",
    details: [
      "Your chats and preferences are private to your Nakama account. AI coaching sends your conversation and relevant training context to Anthropic.",
      "Memory is off until you turn it on. When on, saved memories and your About you note are part of that coaching context. Forget any of them in Settings.",
      "Automatic debriefs also send a small set of calculated observations to Anthropic for the introduction, without raw notes or credentials.",
      "Saved Hevy credentials are encrypted on the server and are not included in model prompts. You approve access on Hevy's website, not by sharing your Hevy password with Nakama.",
    ],
  },
  {
    title: "How automatic reports work",
    details: [
      "Reports compare recorded exercise metrics and recent history in your preferred weight units. Your saved goals inform AI coaching, not the automatic report calculations.",
      "The debrief shows how many exercises could be compared. Its introduction is AI-written when available; if that fails, the recorded-facts version is clearly marked.",
      "Check-in replies stay in that report conversation. Future automatic reports do not yet remember your answers.",
      "A report is saved as an in-app chat after Hevy sends a workout event. Duplicate events do not create extra report chats, and missing data can limit comparisons.",
      "Charts show supported metrics for each exercise when enough history is available. The examples on this page use illustrative data, not a real account.",
    ],
  },
  {
    title: "You stay in control",
    details: [
      "Reading your workouts does not need write approval. Creating or updating Hevy records requires your explicit approval in chat.",
      "Restoring a chat does not replay old tool actions. If a change is interrupted, check Hevy before repeating it.",
      "An answer that finishes while you are away still waits for your approval before changing anything in Hevy.",
      "Disconnecting removes the saved connection from Nakama, not your Hevy workouts. It does not claim to revoke access at Hevy.",
      "Turn automatic reports off in Nakama to stop new reports. This does not stop Hevy sending events; legacy API-key users can also remove their webhook in Hevy.",
    ],
  },
] as const;
