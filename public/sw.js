// Haoly's service worker only shows study reminders. It has no fetch handler and keeps no cache,
// so it can never change how the app loads. Registered only after the learner opts in.
const DEFAULT_MESSAGE = { title: "Haoly", body: "A few cards are waiting for you.", url: "./study/" };

function readMessage(event) {
  try {
    const data = event.data ? event.data.json() : null;
    return {
      title: typeof data?.title === "string" && data.title ? data.title : DEFAULT_MESSAGE.title,
      body: typeof data?.body === "string" && data.body ? data.body : DEFAULT_MESSAGE.body,
      url: typeof data?.url === "string" && data.url ? data.url : DEFAULT_MESSAGE.url,
    };
  } catch {
    return DEFAULT_MESSAGE;
  }
}

// Notifications may only open pages on Haoly's own origin.
function sameOriginUrl(value) {
  try {
    const url = new URL(value, self.registration.scope);
    return url.origin === self.location.origin ? url.href : new URL(DEFAULT_MESSAGE.url, self.registration.scope).href;
  } catch {
    return new URL(DEFAULT_MESSAGE.url, self.registration.scope).href;
  }
}

self.addEventListener("push", (event) => {
  const message = readMessage(event);
  event.waitUntil(
    self.registration.showNotification(message.title, {
      body: message.body,
      icon: new URL("icon-192.png", self.registration.scope).href,
      badge: new URL("favicon-32.png", self.registration.scope).href,
      // One reminder at a time: a new one replaces an unread older one.
      tag: "haoly-study-reminder",
      // Without this, a reminder that replaces an unread one arrives without a sound or banner.
      renotify: true,
      data: { url: sameOriginUrl(message.url) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = sameOriginUrl(event.notification.data?.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const studyWindow = windows.find((client) => new URL(client.url).pathname.includes("/study/"));
      return studyWindow ? studyWindow.focus() : self.clients.openWindow(target);
    }),
  );
});
