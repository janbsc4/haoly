/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly PUBLIC_CHAT_ENABLED?: string;
  readonly PUBLIC_CHAT_API_URL?: string;
  readonly PUBLIC_REMINDERS_API_URL?: string;
  readonly PUBLIC_REMINDERS_VAPID_KEY?: string;
  readonly PUBLIC_FIREBASE_API_KEY?: string;
  readonly PUBLIC_FIREBASE_AUTH_DOMAIN?: string;
  readonly PUBLIC_FIREBASE_PROJECT_ID?: string;
  readonly PUBLIC_FIREBASE_STORAGE_BUCKET?: string;
  readonly PUBLIC_FIREBASE_MESSAGING_SENDER_ID?: string;
  readonly PUBLIC_FIREBASE_APP_ID?: string;
  readonly PUBLIC_FIREBASE_EMULATORS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
