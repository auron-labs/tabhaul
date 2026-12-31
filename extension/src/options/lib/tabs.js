export const normalizeTab = (tab) => ({
  faviconUrl: tab.faviconUrl || tab.favicon_url,
  tabIdHash: tab.tabIdHash || tab.tab_id_hash || "",
  title: tab.title,
  url: tab.url,
  windowId: tab.windowId || tab.window_id || 0,
});

/** Keeps one snapshot per device: more tabs wins, then the higher version. */
export const dedupeDevices = (devices) => {
  const byId = new Map();

  for (const device of devices) {
    const id = device.device_id || device.id;

    if (!id) {
      continue;
    }

    const current = byId.get(id);
    const count = device.tabs?.length || 0;
    const currentCount = current?.tabs?.length || 0;

    if (
      !current ||
      count > currentCount ||
      (count === currentCount &&
        Number(device.version ?? 0) >= Number(current.version ?? 0))
    ) {
      byId.set(id, device);
    }
  }

  return [...byId.values()];
};

/** Splits tabs into window groups, showing at most `limit` tabs in total. */
export const planWindows = (tabs, limit) => {
  const byWindow = Map.groupBy(tabs.map(normalizeTab), (tab) =>
    String(tab.windowId)
  );

  const keys = [...byWindow.keys()].toSorted((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );

  let budget = limit;
  const windows = [];

  for (const [index, key] of keys.entries()) {
    const all = byWindow.get(key);
    const visible = all.slice(0, Math.max(0, budget));
    budget -= visible.length;

    if (visible.length) {
      windows.push({ all, id: key, ordinal: index + 1, visible });
    }
  }

  const shown = windows.reduce((sum, window) => sum + window.visible.length, 0);

  return { hidden: tabs.length - shown, windows };
};
