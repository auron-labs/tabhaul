/* global logger */

export const ext = typeof browser === "undefined" ? chrome : browser;

export const isBackgroundUnavailableError = (error) =>
  /Receiving end does not exist|Could not establish connection|the message port closed before a response|no tab with id|Extension context invalidated/iu.test(
    error?.message || String(error)
  );

export const openTab = async (url, notify) => {
  if (!url) {
    return;
  }

  try {
    await ext.tabs.create({ active: true, url });
  } catch (error) {
    logger.warn("Failed to open tab:", error);
    notify("Failed to open tab");
  }
};

export const openWindowTabs = async (urls, notify) => {
  const clean = urls.filter(Boolean);

  if (clean.length === 0) {
    return;
  }

  if (clean.length === 1) {
    await openTab(clean[0], notify);

    return;
  }

  try {
    if (ext.windows?.create) {
      await ext.windows.create({ focused: true, url: clean });

      return;
    }
  } catch (error) {
    logger.warn("windows.create failed:", error);
  }

  for (const [index, url] of clean.entries()) {
    // Tabs are opened one at a time to keep their order.
    // oxlint-disable-next-line no-await-in-loop
    await ext.tabs.create({ active: index === 0, url });
  }
};

export const downloadJson = async (value, filename) => {
  const blob = new Blob([JSON.stringify(value, null, 2)], {
    type: "application/json",
  });

  const url = URL.createObjectURL(blob);

  await ext.downloads.download({ filename, saveAs: true, url });
  URL.revokeObjectURL(url);
};
