const announceUpdate = () => {
  window.dispatchEvent(new Event("inkflow:pwa-update"));
};

const watchRegistration = (registration) => {
  if (registration.waiting && navigator.serviceWorker.controller) announceUpdate();

  registration.addEventListener("updatefound", () => {
    const installingWorker = registration.installing;
    if (!installingWorker) return;

    installingWorker.addEventListener("statechange", () => {
      if (
        installingWorker.state === "installed" &&
        navigator.serviceWorker.controller
      ) {
        announceUpdate();
      }
    });
  });
};

export const registerServiceWorker = () => {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;

  window.addEventListener("load", async () => {
    try {
      const registration = await navigator.serviceWorker.register("/sw.js", {
        scope: "/",
      });
      watchRegistration(registration);

      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") registration.update();
      });
    } catch (error) {
      console.error("Inkflow offline support could not be started:", error);
    }
  });
};
