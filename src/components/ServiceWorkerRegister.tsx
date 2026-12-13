"use client";

import { useEffect } from "react";

export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") return; // avoid caching dev/HMR output
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Installability just degrades to a normal web page if this fails.
    });
  }, []);
  return null;
}
