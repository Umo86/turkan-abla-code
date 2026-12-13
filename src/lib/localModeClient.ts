let cachedLocalMode: boolean | null = null;

export async function getLocalEmulatorMode(): Promise<boolean> {
  if (cachedLocalMode !== null) return cachedLocalMode;
  try {
    const response = await fetch("/api/dev/config", { cache: "no-store" });
    const data = await response.json() as { localEmulatorMode?: boolean };
    cachedLocalMode = response.ok && data.localEmulatorMode === true;
  } catch {
    cachedLocalMode = false;
  }
  return cachedLocalMode;
}
