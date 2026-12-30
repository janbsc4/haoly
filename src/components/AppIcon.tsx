type IconName = "study" | "mastered" | "favorites" | "listen" | "chat" | "newChat" | "account" | "sound" | "muted" | "send" | "close" | "packs" | "search" | "filters" | "stats" | "more";

const paths: Record<IconName, string> = {
  study: "M8 3h11a2 2 0 0 1 2 2v11M5 7h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z",
  mastered: "M20 11v1a8 8 0 1 1-4.7-7.3M8 11l4 4 9-10",
  favorites: "m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z",
  listen: "M4 18v-6a8 8 0 0 1 16 0v6M20 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3ZM4 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H4Z",
  chat: "M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-2 2v-10A8.5 8.5 0 0 1 21 11.5Z",
  newChat: "M21 15a4 4 0 0 1-4 4H7l-4 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4ZM8 11h8m-4-4v8",
  account: "M20 21a8 8 0 0 0-16 0M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  sound: "M11 4 5 9H2v6h3l6 5ZM15 8a6 6 0 0 1 0 8M18 4a11 11 0 0 1 0 16",
  muted: "M11 4 5 9H2v6h3l6 5ZM16 9l6 6m0-6-6 6",
  send: "M12 20V4m-7 7 7-7 7 7",
  close: "m6 6 12 12M6 18 18 6",
  packs: "M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM5 7.5q1.5 2 4.3 2.800M19 7.5q-1.5 2-4.3 2.800M14.7 11a2.7 2.7 0 1 1-5.400 0 2.7 2.7 0 0 1 5.400 0Z",
  search: "M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Zm-2 4.5 5 5",
  stats: "M4 20h16M7 16v-4M12 16V5M17 16V9",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  filters: "M4 7h16M4 17h16M9 4v6M15 14v6",
};

export function AppIcon({ name }: { name: IconName }) {
  return (
    <svg className="app-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
