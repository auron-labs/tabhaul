import { ext } from "./ext";

const RESTRICTED_SCHEMES = [
  "chrome://",
  "chrome-extension://",
  "moz-extension://",
  "about:",
  "file://",
  "edge://",
  "opera://",
];

const captureLocalSnapshot = async () => {
  const windows = await ext.windows.getAll({ populate: true });

  return windows
    .flatMap((window) => window.tabs)
    .filter(
      (tab) =>
        tab.url &&
        !RESTRICTED_SCHEMES.some((scheme) => tab.url.startsWith(scheme))
    )
    .map((tab) => ({
      discarded: tab.discarded,
      faviconUrl: tab.favIconUrl || "",
      lastActiveAt: new Date().toISOString(),
      pinned: tab.pinned,
      tabId: tab.id,
      title: tab.title || "",
      url: tab.url,
      windowId: tab.windowId,
    }));
};

const mergeRemoteTabs = async (storage, incoming, sinceVersion) => {
  if (!sinceVersion) {
    await storage.setRemoteTabs(incoming);

    return;
  }

  const existing = await storage.getRemoteTabs();

  const byId = new Map(
    [...(existing || []), ...incoming].map((device) => [
      device.device_id,
      device,
    ])
  );

  await storage.setRemoteTabs([...byId.values()]);
};

/** Syncs from this page when the background worker cannot. */
export const performDirectSync = async (storage, api) => {
  const config = await storage.getConfig();

  if (!config.serverUrl || !config.deviceToken) {
    throw new Error("Not configured");
  }

  api.setServerUrl(config.serverUrl);
  api.setDeviceToken(config.deviceToken);

  const syncState = await storage.getSyncState();
  let lastServerVersion = syncState?.lastServerVersion || 0;

  const tabs = await captureLocalSnapshot();
  await storage.setTabSnapshot(tabs);

  let snapshot = null;

  if (tabs.length > 0) {
    snapshot = await api.uploadSnapshot({ tabs, version: Date.now() });
    const version = snapshot?.server_version || snapshot?.serverVersion;

    lastServerVersion = Math.max(lastServerVersion, Number(version) || 0);
  }

  const cached = (await storage.getRemoteTabs()) || [];

  const since = cached.some((device) => device.tabs?.length > 0)
    ? lastServerVersion
    : 0;

  const remote = await api.getCurrentTabs(since);

  if (remote?.devices) {
    await mergeRemoteTabs(storage, remote.devices, since);
    lastServerVersion = Math.max(
      lastServerVersion,
      ...remote.devices.map((device) => Number(device.version) || 0)
    );
  }

  await storage.setSyncState({
    lastServerVersion,
    lastSyncResult: {
      quotaStatus: snapshot?.quotaStatus || null,
      snapshotCount: tabs.length,
      snapshotSynced: true,
    },
    lastSyncTime: new Date().toISOString(),
  });

  return { snapshotCount: tabs.length };
};
