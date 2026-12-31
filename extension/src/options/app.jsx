/* global APIClient, StorageManager, logger */
import {
  Activity,
  Bookmark,
  History,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings,
  Wrench,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Toaster, toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { ext, isBackgroundUnavailableError } from "./lib/ext";
import { formatBrowserName } from "./lib/format";
import { OptionsContext, useStorageChange } from "./options-context";
import { AdvancedTab } from "./tabs/advanced";
import { BookmarksTab } from "./tabs/bookmarks";
import { HistoryTab } from "./tabs/history";
import { SetupTab } from "./tabs/setup";
import { SyncTab } from "./tabs/sync";
import { SyncedTabsTab } from "./tabs/synced-tabs";

const storage = new StorageManager();
const api = new APIClient();

const OPEN_TAB_KEY = "optionsOpenTab";
const SIDEBAR_KEY = "keepsyncOptionsSidebarCollapsed";

const SECTIONS = [
  { Icon: Settings, Panel: SetupTab, id: "setup", label: "Setup" },
  { Icon: RefreshCw, Panel: SyncTab, id: "sync", label: "Sync" },
  { Icon: Bookmark, Panel: BookmarksTab, id: "bookmarks", label: "Bookmarks" },
  { Icon: Activity, Panel: SyncedTabsTab, id: "tabs", label: "Tabs" },
  { Icon: History, Panel: HistoryTab, id: "history", label: "History" },
  { Icon: Wrench, Panel: AdvancedTab, id: "advanced", label: "Advanced" },
];

const applyCredentials = (config) => {
  if (config.serverUrl) {
    api.setServerUrl(config.serverUrl);
  }

  api.setDeviceToken(config.deviceToken || null);
};

const notify = (message) => toast(message);

const notifyBackground = async (config) => {
  try {
    await ext.runtime.sendMessage({ config, type: "UPDATE_CONFIG" });
  } catch (error) {
    if (!isBackgroundUnavailableError(error)) {
      logger.warn("Failed to notify background:", error);
    }
  }
};

/** Records whether the server answers, unless it was checked very recently. */
const probeServer = async (config, force) => {
  if (!config.serverUrl || !config.deviceToken) {
    return;
  }

  const previous = await storage.getSyncState();

  const age = previous?.lastHeartbeatAt
    ? Date.now() - new Date(previous.lastHeartbeatAt).getTime()
    : Number.POSITIVE_INFINITY;

  if (!force && previous?.serverReachable === true && age < 15_000) {
    return;
  }

  applyCredentials(config);
  const now = new Date().toISOString();

  try {
    await api.healthCheck();
    await storage.setSyncState({
      lastHeartbeatAt: now,
      lastServerError: null,
      serverReachable: true,
    });
  } catch (error) {
    await storage.setSyncState({
      lastHeartbeatAt: now,
      lastServerError: error?.message || "Server unreachable",
      serverReachable: false,
    });
  }
};

const readSyncStatus = async (force = false) => {
  const config = await storage.getConfig();
  await probeServer(config, force);
  const syncState = await storage.getSyncState();
  const queued = await storage.getQueuedEvents();

  return {
    configured: Boolean(config.serverUrl && config.deviceToken),
    online: navigator.onLine,
    queued: queued?.length || 0,
    syncState,
  };
};

const initialSidebarCollapsed = () => {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch {
    return false;
  }
};

const resolveDark = (mode) =>
  mode === "dark" ||
  (mode === "auto" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches);

const useTheme = (initialMode) => {
  const [mode, setMode] = useState(initialMode);
  const [dark, setDark] = useState(() => resolveDark(initialMode));

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");

    const apply = () => {
      const next = resolveDark(mode);
      document.documentElement.classList.toggle("dark", next);
      setDark(next);
    };

    apply();
    media.addEventListener("change", apply);

    return () => media.removeEventListener("change", apply);
  }, [mode]);

  const setTheme = useCallback(async (next) => {
    setMode(next);

    try {
      const config = await storage.getConfig();
      await storage.setConfig({ ...config, theme: next });
    } catch (error) {
      logger.error("Failed to save theme:", error);
      toast.error("Could not save the theme");
    }
  }, []);

  return { dark, mode, setTheme };
};

const useDevices = (connection) => {
  const [devices, setDevices] = useState({ items: [], loading: true });
  const [currentDeviceId, setCurrentDeviceId] = useState(null);

  const reload = useCallback(async () => {
    setDevices({ items: [], loading: true });

    try {
      const config = await storage.getConfig();

      if (!config.serverUrl || !config.deviceToken) {
        setDevices({
          empty: "Connect a device to manage devices.",
          items: [],
        });

        return;
      }

      applyCredentials(config);
      const info = await storage.getDeviceInfo();
      const currentId = info?.id || null;
      setCurrentDeviceId(currentId);

      const syncState = await storage.getSyncState();

      const lastSync = syncState?.lastSyncTime
        ? new Date(syncState.lastSyncTime).toLocaleString()
        : "never";

      try {
        const response = await api.getDevices();
        const items = response?.devices || [];
        await storage.setCachedDevicesList(items);
        setDevices({ empty: "No devices found.", items });
      } catch (error) {
        logger.warn(
          "Failed to load devices from server; using cache if available",
          error
        );
        const cached = await storage.getCachedDevicesList();
        const items = cached?.devices || [];

        const savedAt =
          cached?.updatedAt > 0
            ? new Date(cached.updatedAt).toLocaleString(undefined, {
                dateStyle: "short",
                timeStyle: "short",
              })
            : "earlier";

        const onlyThisDevice = items.length === 1 && items[0]?.id === currentId;

        setDevices({
          empty: `No cached devices. Server unreachable. Last sync: ${lastSync}. Connect once while the server is up to cache this list.`,
          items,
          notice: onlyThisDevice
            ? `Server unreachable. Only this device is in the saved list. Last sync: ${lastSync}.`
            : `Could not reach the server. Showing devices list saved in this extension (${savedAt}). Last sync: ${lastSync}.`,
        });
      }
    } catch (error) {
      logger.error("Failed to load devices:", error);
      setDevices({ empty: "Failed to load devices.", items: [] });
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, connection]);

  return { currentDeviceId, devices, reloadDevices: reload };
};

const ConfirmDialog = ({ onClose, request }) => {
  const [pending, setPending] = useState(false);

  const confirm = async (event) => {
    event.preventDefault();
    setPending(true);

    try {
      await request.onConfirm();
    } catch (error) {
      logger.error(`${request.title} failed:`, error);
      toast.error(error?.message || String(error));
    } finally {
      setPending(false);
      onClose();
    }
  };

  return (
    <AlertDialog open={Boolean(request)} onOpenChange={onClose}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{request?.title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="flex flex-col gap-2">{request?.body}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending}
            onClick={confirm}
          >
            {request?.confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

const Shell = ({ boot }) => {
  const [activeTab, setActiveTab] = useState(boot.tab);
  const [config, setConfig] = useState(boot.config);
  const [prefs, setPrefs] = useState(boot.preferences);
  const [connection, setConnection] = useState(boot.connection);

  const [status, setStatus] = useState(
    boot.connection ? null : { message: "Not connected", state: "error" }
  );

  const [sync, setSync] = useState(null);
  const [loading, setLoading] = useState(null);
  const [confirmRequest, setConfirmRequest] = useState(null);
  const [collapsed, setCollapsed] = useState(initialSidebarCollapsed);
  const [dataVersion, setDataVersion] = useState(0);
  const [focus, setFocus] = useState(null);

  const theme = useTheme(boot.config.theme || "auto");
  const { currentDeviceId, devices, reloadDevices } = useDevices(connection);

  const refreshSync = useCallback(async ({ force = false } = {}) => {
    try {
      setSync(await readSyncStatus(force));
    } catch (error) {
      logger.warn("Failed to read sync status:", error);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "setup" || activeTab === "sync") {
      void refreshSync();
    }
  }, [activeTab, connection, refreshSync]);

  useStorageChange((changes) => {
    if (changes.syncState) {
      void refreshSync();
    }
  });

  const showStatus = useCallback(
    (state, message) => {
      setStatus({ message, state });

      // The status line lives on Setup, so surface errors raised elsewhere.
      if (state === "error" && activeTab !== "setup") {
        toast.error(message);
      }
    },
    [activeTab]
  );

  const saveConfiguration = useCallback(async (updates) => {
    const next = { ...(await storage.getConfig()), ...updates };
    await storage.setConfig(next);
    setConfig(next);
    await notifyBackground(next);
  }, []);

  const savePreferences = useCallback(async (updates) => {
    await storage.setPreferences(updates);
    setPrefs((current) => ({ ...current, ...updates }));
    notify("Preferences saved");
  }, []);

  const disconnect = useCallback(async () => {
    await saveConfiguration({ deviceToken: "" });
    await storage.setDeviceInfo({ id: null });
    api.setDeviceToken(null);
    setConnection(null);
    setStatus({ message: "Not connected", state: "error" });
  }, [saveConfiguration]);

  const withLoading = async (text, task) => {
    setLoading(text);

    try {
      return await task();
    } finally {
      setLoading(null);
    }
  };

  const deviceLabel = (id) => {
    if (!id) {
      return "Unknown device";
    }

    const device = devices.items.find((item) => item.id === id);

    if (!device) {
      return `Device ${String(id).slice(0, 8)}…`;
    }

    return `${formatBrowserName(device.browser)} — ${device.device_name || id.slice(-6)}`;
  };

  const deviceOptions = [
    ["", "All devices"],
    ...devices.items.map((device) => [device.id, deviceLabel(device.id)]),
  ];

  const toggleSidebar = () => {
    try {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? "0" : "1");
    } catch {
      /* The choice is only remembered when storage is available. */
    }

    setCollapsed(!collapsed);
  };

  const value = {
    activeTab,
    api,
    config,
    confirm: setConfirmRequest,
    connection,
    currentDeviceId,
    dataChanged: () => setDataVersion((version) => version + 1),
    dataVersion,
    deviceLabel,
    deviceOptions,
    devices,
    disconnect,
    focus,
    notify,
    prefs,
    refreshSync,
    reloadDevices,
    saveConfiguration,
    savePreferences,
    setConnection,
    setFocus,
    showStatus,
    status,
    storage,
    sync,
    theme,
    withLoading,
  };

  const themeLabel = {
    auto: `Auto · ${theme.dark ? "dark" : "light"}`,
    dark: "Dark",
    light: "Light",
  }[theme.mode];

  return (
    <OptionsContext value={value}>
      <div className="mx-auto max-w-[1800px] p-4 md:p-8">
        <header className="mb-6 flex items-center justify-between gap-4">
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <img src={ext.runtime.getURL("icons/icon.svg")} alt="" width="24" />
            KeepSync
          </h1>
          <div className="text-muted-foreground flex items-center gap-3 text-xs">
            <span className="font-mono">
              v{ext.runtime.getManifest().version}
            </span>
            <Button
              variant="outline"
              size="sm"
              aria-label="Toggle theme"
              title="Toggle theme"
              onClick={() =>
                theme.setTheme(
                  { auto: "light", dark: "auto", light: "dark" }[theme.mode]
                )
              }
            >
              {themeLabel}
            </Button>
          </div>
        </header>

        <Tabs
          orientation="vertical"
          value={activeTab}
          onValueChange={setActiveTab}
          className="flex-col gap-6 md:flex-row"
        >
          <aside
            aria-label="Settings navigation"
            className="flex shrink-0 flex-col items-start gap-2"
          >
            <Button
              variant="ghost"
              size="icon"
              className="hidden md:inline-flex"
              aria-expanded={!collapsed}
              aria-label={collapsed ? "Expand sidebar" : "Minimise sidebar"}
              title={collapsed ? "Expand sidebar" : "Minimise sidebar"}
              onClick={toggleSidebar}
            >
              {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
            <TabsList
              aria-label="Settings sections"
              className="w-full max-md:flex-row! max-md:flex-wrap"
            >
              {SECTIONS.map(({ Icon, id, label }) => (
                <TabsTrigger
                  key={id}
                  value={id}
                  title={label}
                  className="min-h-9 justify-start px-3 max-md:w-auto! max-md:flex-none"
                >
                  <Icon />
                  <span
                    className={
                      collapsed ? "md:sr-only" : "md:w-28 md:text-left"
                    }
                  >
                    {label}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </aside>

          <main className="min-w-0 flex-1">
            {SECTIONS.map(({ Panel, id }) => (
              // Panels stay mounted so filters and form input survive switching.
              <TabsContent
                key={id}
                value={id}
                forceMount
                className="flex flex-col gap-4 data-[state=inactive]:hidden"
              >
                <Panel active={activeTab === id} />
              </TabsContent>
            ))}
          </main>
        </Tabs>
      </div>

      <ConfirmDialog
        request={confirmRequest}
        onClose={() => setConfirmRequest(null)}
      />
      {loading ? (
        <div
          role="status"
          className="bg-background/80 fixed inset-0 z-50 flex flex-col items-center justify-center gap-3"
        >
          <Loader2 className="size-8 animate-spin" aria-hidden="true" />
          {loading}
        </div>
      ) : null}
      <Toaster
        theme={theme.dark ? "dark" : "light"}
        position="bottom-right"
        closeButton
        duration={4500}
      />
    </OptionsContext>
  );
};

const loadBootState = async () => {
  const config = await storage.getConfig();
  const preferences = await storage.getPreferences();
  const deviceInfo = await storage.getDeviceInfo();
  applyCredentials(config);

  // The popup stores which tab to open, e.g. for "Open history".
  let tab = "setup";

  try {
    const stored = await ext.storage.local.get(OPEN_TAB_KEY);
    const requested = stored[OPEN_TAB_KEY];

    if (SECTIONS.some(({ id }) => id === requested)) {
      await ext.storage.local.remove(OPEN_TAB_KEY);
      tab = requested;
    }
  } catch (error) {
    logger.warn("options tab hint:", error);
  }

  const connection =
    config.deviceToken && deviceInfo?.id
      ? { deviceId: deviceInfo.id, serverUrl: config.serverUrl }
      : null;

  return { config, connection, preferences, tab };
};

export const App = () => {
  const [boot, setBoot] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        setBoot(await loadBootState());
      } catch (error) {
        logger.error("Failed to load settings:", error);
        setBoot({ error });
      }
    };

    void load();
  }, []);

  if (boot?.error) {
    return <p className="p-8">Could not load settings: {boot.error.message}</p>;
  }

  return boot ? <Shell boot={boot} /> : null;
};
