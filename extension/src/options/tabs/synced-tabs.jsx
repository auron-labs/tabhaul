/* global detectBrowser, logger */
import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";

import {
  Actions,
  Empty,
  Favicon,
  Notice,
  Section,
  SelectField,
} from "../components";
import { openTab, openWindowTabs } from "../lib/ext";
import { formatBrowserName, formatShortDateTime } from "../lib/format";
import { dedupeDevices, planWindows } from "../lib/tabs";
import { useOptions, useStorageChange } from "../options-context";

const POLL_MS = 60_000;

/** sessionStorage JSON: { [deviceId]: true } when that device is minimised */
const COLLAPSED_KEY = "keepsyncTabsDeviceCollapsed";

const HEARTBEAT_FIELDS = new Set([
  "serverReachable",
  "lastHeartbeatAt",
  "lastServerError",
]);

const isOnlyHeartbeat = ({ newValue, oldValue }) =>
  Boolean(newValue && oldValue) &&
  Object.keys({ ...oldValue, ...newValue }).every(
    (key) => oldValue[key] === newValue[key] || HEARTBEAT_FIELDS.has(key)
  );

const readCollapsed = () => {
  try {
    return JSON.parse(sessionStorage.getItem(COLLAPSED_KEY)) || {};
  } catch {
    return {};
  }
};

const writeCollapsed = (deviceId, collapsed) => {
  try {
    sessionStorage.setItem(
      COLLAPSED_KEY,
      JSON.stringify({ ...readCollapsed(), [deviceId]: collapsed })
    );
  } catch {
    /* The choice is only remembered when storage is available. */
  }
};

/**
 * `background` re-reads what the service worker just stored instead of calling
 * GET /tabs/current again; polls and explicit refreshes use the network.
 */
const fetchTabs = async ({ api, background, storage }) => {
  const config = await storage.getConfig();

  if (!config.serverUrl || !config.deviceToken) {
    return { devices: [], empty: "Connect a device to view synced tabs." };
  }

  api.setServerUrl(config.serverUrl);
  api.setDeviceToken(config.deviceToken);

  const syncState = await storage.getSyncState();
  const readStored = async () => (await storage.getRemoteTabs()) || [];
  let devices = [];
  let cacheReason = null;

  if (background) {
    devices = await readStored();

    if (syncState?.serverReachable === false && devices.length > 0) {
      cacheReason = "error";
    }
  } else {
    try {
      const response = await api.getCurrentTabs();
      devices = response?.devices || [];

      if (devices.length > 0) {
        await storage.setRemoteTabs(devices);
      } else {
        devices = await readStored();
        cacheReason = devices.length > 0 ? "stale" : null;
      }
    } catch (error) {
      logger.warn(
        "getCurrentTabs failed; showing saved copy from extension storage",
        error
      );
      devices = await readStored();
      cacheReason = "error";
    }
  }

  let notice = null;

  if (cacheReason) {
    const savedAt = formatShortDateTime(
      await storage.getRemoteTabsUpdatedAt(),
      "earlier"
    );

    notice =
      cacheReason === "stale"
        ? `The server returned an empty tab snapshot. Showing the last one saved in this extension (${savedAt}).`
        : `Could not reach the server. Showing data saved in this extension (last snapshot: ${savedAt}).`;
  }

  return {
    devices: dedupeDevices(devices),
    empty:
      cacheReason === "error"
        ? "The server is unreachable and this extension has no tab snapshot in storage. Remote tabs are saved to chrome.storage.local only after a successful online load. Reconnect, open this page, and the list should refresh. If you never saw other devices' tabs while online, nothing was stored yet."
        : "No synced tabs to display.",
    notice,
  };
};

const TabItem = ({ deviceId, showFavicons, tab }) => {
  const { focus, notify, setFocus } = useOptions();

  const focused =
    focus?.deviceId === deviceId &&
    (focus.tabIdHash
      ? tab.tabIdHash === focus.tabIdHash
      : (tab.url || "") === (focus.url || "") &&
        tab.windowId === (focus.windowId ?? 0));

  return (
    <div
      className={`flex items-center gap-2 rounded-md px-2 py-1 ${focused ? "bg-accent" : "hover:bg-muted"}`}
    >
      <button
        type="button"
        title="Filter raw events (Advanced) to this tab"
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
        onClick={() => setFocus({ ...tab, deviceId })}
      >
        {showFavicons ? (
          <Favicon url={tab.faviconUrl} pageUrl={tab.url} />
        ) : null}
        <span className="min-w-0">
          <span className="block truncate text-sm">
            {tab.title || "Untitled"}
          </span>
          <span className="text-muted-foreground block truncate text-xs">
            {tab.url}
          </span>
        </span>
      </button>
      <Button
        variant="outline"
        size="xs"
        title="Open in a new tab"
        onClick={() => openTab(tab.url, notify)}
      >
        Open
      </Button>
    </div>
  );
};

const DeviceSection = ({ device, maxTabs, showFavicons }) => {
  const { currentDeviceId, notify } = useOptions();
  const id = device.device_id || device.id;

  // Old registrations may carry the wrong tag, so trust the running browser.
  const browserName = formatBrowserName(
    id === currentDeviceId ? detectBrowser() : device.browser
  );

  const tabs = device.tabs || [];
  const { hidden, windows } = planWindows(tabs, maxTabs);

  return (
    <Collapsible
      defaultOpen={!readCollapsed()[id]}
      onOpenChange={(open) => writeCollapsed(id, !open)}
      className="rounded-lg border p-2"
    >
      <CollapsibleTrigger className="group flex w-full items-center gap-2 font-medium">
        <ChevronRight className="size-4 transition-transform group-data-[state=open]:rotate-90" />
        {browserName} — {device.device_name || id.slice(-6)}
        <Badge variant="secondary" className="ml-auto">
          {tabs.length}
        </Badge>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-2 pt-2">
        {windows.map((window) => (
          <Collapsible key={window.id} defaultOpen>
            <div className="flex items-center justify-between">
              <CollapsibleTrigger className="group text-muted-foreground flex items-center gap-2 text-sm">
                <ChevronRight className="size-3 transition-transform group-data-[state=open]:rotate-90" />
                Window {window.ordinal} · {window.all.length} tab
                {window.all.length === 1 ? "" : "s"}
              </CollapsibleTrigger>
              <Button
                variant="link"
                size="xs"
                onClick={() =>
                  openWindowTabs(
                    window.all.map((tab) => tab.url),
                    notify
                  )
                }
              >
                {window.all.length > 1 ? "Open all" : "Open"}
              </Button>
            </div>
            <CollapsibleContent>
              {window.visible.map((tab, index) => (
                <TabItem
                  key={tab.tabIdHash || `${tab.url}|${index}`}
                  deviceId={id}
                  showFavicons={showFavicons}
                  tab={tab}
                />
              ))}
            </CollapsibleContent>
          </Collapsible>
        ))}
        {hidden > 0 ? (
          <p className="text-muted-foreground text-xs">
            {hidden} more tab(s) not shown. Raise the limit in Advanced.
          </p>
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  );
};

export const SyncedTabsTab = ({ active }) => {
  const { api, dataVersion, prefs, storage } = useOptions();
  const [result, setResult] = useState(null);
  const [deviceFilter, setDeviceFilter] = useState("");
  const [search, setSearch] = useState("");

  const reload = useCallback(
    async ({ background = false } = {}) => {
      try {
        setResult(await fetchTabs({ api, background, storage }));
      } catch (error) {
        logger.error("Failed to load synced tabs:", error);
        setResult({ devices: [], empty: "Failed to load synced tabs." });
      }
    },
    [api, storage]
  );

  useEffect(() => {
    if (!active) {
      return;
    }

    reload();
    const timer = setInterval(() => reload(), POLL_MS);

    return () => clearInterval(timer);
  }, [active, dataVersion, reload]);

  useStorageChange((changes) => {
    if (active && changes.syncState && !isOnlyHeartbeat(changes.syncState)) {
      reload({ background: true });
    }
  });

  const devices = result?.devices || [];

  const options = [
    ["", "All devices"],
    ...devices.map((device) => {
      const id = device.device_id || device.id;

      return [
        id,
        `${formatBrowserName(device.browser)} — ${device.device_name || id.slice(-6)}`,
      ];
    }),
  ];

  const term = search.trim().toLowerCase();

  const inDevice = devices.filter(
    (device) =>
      !deviceFilter || (device.device_id || device.id) === deviceFilter
  );

  const visible = inDevice
    .map((device) =>
      term
        ? {
            ...device,
            tabs: (device.tabs || []).filter((tab) =>
              `${tab.title || ""} ${tab.url || ""}`.toLowerCase().includes(term)
            ),
          }
        : device
    )
    .filter((device) => device.tabs?.length > 0);

  const searchedOut = term && inDevice.some((device) => device.tabs?.length);
  const maxTabs = Math.max(10, Math.min(100, prefs.maxTabsPerDevice || 50));

  return (
    <Section
      title="Synced tabs across devices"
      description="Live tab snapshots from every paired browser. Filter by device or search by title and URL."
    >
      <SelectField
        label="Device"
        value={deviceFilter}
        onValueChange={setDeviceFilter}
        options={options}
      />
      <Actions>
        <Button onClick={() => reload()}>Refresh</Button>
      </Actions>
      <Notice>{visible.length > 0 ? result?.notice : null}</Notice>
      <Input
        type="search"
        aria-label="Search by title or URL"
        placeholder="Search by title or URL"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {result === null ? <Empty>Loading tabs…</Empty> : null}
      {result && visible.length === 0 ? (
        <Empty>
          {searchedOut ? "No tabs match your search." : result.empty}
        </Empty>
      ) : null}
      {visible.map((device) => (
        <DeviceSection
          key={device.device_id || device.id}
          device={device}
          maxTabs={maxTabs}
          showFavicons={prefs.showFavicons !== false}
        />
      ))}
    </Section>
  );
};
