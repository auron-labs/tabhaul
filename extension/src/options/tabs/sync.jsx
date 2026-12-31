/* global formatQuotaSizeLabel, logger, quotaBarPercent */
import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { Actions, CheckboxField, Section, SelectField } from "../components";
import { ext, isBackgroundUnavailableError } from "../lib/ext";
import { formatDateTime, truncate } from "../lib/format";
import { performDirectSync } from "../lib/sync";
import { useOptions } from "../options-context";

const INTERVALS = [
  ["5000", "Every 5 seconds"],
  ["60000", "Every minute"],
  ["300000", "Every 5 minutes"],
  ["600000", "Every 10 minutes"],
  ["1800000", "Every 30 minutes"],
];

const QUOTA_TTL_MS = 2000;
const DRIFT_BYTES = 64 * 1024;

const scheduleAlarm = ({ syncEnabled, syncInterval }) => {
  if (!syncEnabled) {
    ext.alarms.clear("periodicSync");

    return;
  }

  // Must match `getPeriodicSyncAlarmMinutes` in background.js: alarms are
  // minute-based fallbacks; sub-minute options use setInterval in the worker.
  const minutes = Math.max(
    1,
    Math.min(24 * 60, Math.round(syncInterval / 60_000))
  );

  ext.alarms.create("periodicSync", {
    delayInMinutes: minutes,
    periodInMinutes: minutes,
  });
};

const useQuota = () => {
  const { api, storage } = useOptions();
  const [quota, setQuota] = useState(null);
  const fetched = useRef({ at: 0, request: null });

  const reload = useCallback(
    async ({ force = false } = {}) => {
      try {
        const config = await storage.getConfig();

        if (!config.serverUrl || !config.deviceToken) {
          setQuota(null);

          return;
        }

        if (!force && Date.now() - fetched.current.at < QUOTA_TTL_MS) {
          return;
        }

        fetched.current.request ??= (async () => {
          api.setServerUrl(config.serverUrl);
          api.setDeviceToken(config.deviceToken);

          try {
            const response = await api.getQuota();
            fetched.current.at = Date.now();

            return response;
          } finally {
            fetched.current.request = null;
          }
        })();

        const response = await fetched.current.request;
        const next = response ? api.normalizeQuota(response) : {};
        setQuota(next);

        if (response) {
          await storage.setCachedQuota(next);
        }
      } catch (error) {
        logger.warn("Failed to fetch quota:", error);
        const cached = await storage.getCachedQuota();
        setQuota(cached?.quota || {});
      }
    },
    [api, storage]
  );

  return { quota, reload };
};

const QuotaBreakdown = ({ quota }) => {
  const usage = quota.usageBytes ?? 0;
  const rows = quota.tabHistoryCount ?? 0;
  const sum = quota.tabHistoryBytesSum ?? 0;
  const drift = Math.abs(usage - sum);
  const events = quota.recentEvents || [];

  return (
    <Collapsible>
      <CollapsibleTrigger asChild>
        <Button variant="ghost" size="sm" className="group">
          <ChevronRight className="transition-transform group-data-[state=open]:rotate-90" />
          Tab history — row count &amp; recent event sizes
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="text-muted-foreground flex flex-col gap-2 pt-2 text-sm">
        <p>
          {rows > 0
            ? `${rows.toLocaleString()} tab history rows stored; sum of per-row estimates ${formatQuotaSizeLabel(sum)}; average ${((quota.avgEventBytes ?? 0) / 1024).toFixed(2)} KB per row. (Server quota counter may differ slightly from this sum if older builds miscounted.)`
            : "No tab history rows on the server for this account yet."}
        </p>
        {rows > 0 && drift > DRIFT_BYTES ? (
          <p className="text-destructive">
            Quota counter ({formatQuotaSizeLabel(usage)}) differs from sum of
            row estimates ({formatQuotaSizeLabel(sum)}) by{" "}
            {formatQuotaSizeLabel(drift)}. A future server build can reconcile
            these; data above shows the real row count and sizes.
          </p>
        ) : null}
        <div className="max-h-80 overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When (UTC)</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Est. size</TableHead>
                <TableHead>URL</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4}>—</TableCell>
                </TableRow>
              ) : null}
              {events.map((event, index) => {
                const url = event.url || "";

                return (
                  <TableRow key={event.id ?? index}>
                    <TableCell className="font-mono">
                      {event.occurredAt || event.occurred_at || ""}
                    </TableCell>
                    <TableCell>
                      {event.eventType || event.event_type || ""}
                    </TableCell>
                    <TableCell className="font-mono">
                      {(
                        Number(event.sizeBytes ?? event.size_bytes ?? 0) / 1024
                      ).toFixed(2)}{" "}
                      KB
                    </TableCell>
                    <TableCell title={url}>{truncate(url, 70)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
};

const statusText = (sync) => {
  if (!sync) {
    return "Unknown";
  }

  if (!sync.configured) {
    return "Not configured";
  }

  return sync.online ? "Browser online" : "Browser offline";
};

const serverText = (syncState) => {
  if (syncState?.serverReachable === false) {
    return "Unreachable";
  }

  return syncState?.serverReachable === true ? "Reachable" : "Unknown";
};

export const SyncTab = () => {
  const {
    api,
    config,
    dataChanged,
    notify,
    refreshSync,
    saveConfiguration,
    showStatus,
    storage,
    sync,
    withLoading,
  } = useOptions();

  const { quota, reload: reloadQuota } = useQuota();

  useEffect(() => {
    void reloadQuota();
  }, [reloadQuota, sync]);

  const settings = {
    enableNotifications: config.enableNotifications !== false,
    enableRealtime: config.enableRealtime !== false,
    syncEnabled: config.syncEnabled !== false,
    syncInterval: config.syncInterval || 5000,
  };

  const save = async (update) => {
    const next = { ...settings, ...update };
    await saveConfiguration(next);
    scheduleAlarm(next);
    notify("Sync settings saved");
  };

  const finishSync = async (message) => {
    notify(message);
    dataChanged();
    await refreshSync({ force: true });
  };

  const syncNow = () =>
    withLoading("Syncing tabs...", async () => {
      try {
        const response = await ext.runtime.sendMessage({ type: "MANUAL_SYNC" });

        if (response.success) {
          await finishSync("Sync complete");

          return;
        }
      } catch (error) {
        if (!isBackgroundUnavailableError(error)) {
          logger.warn(
            "Background sync failed, falling back to direct sync:",
            error
          );
        }
      }

      try {
        const result = await performDirectSync(storage, api);
        await finishSync(`Sync complete: ${result.snapshotCount} tabs`);
      } catch (error) {
        showStatus("error", `Sync failed: ${error.message}`);
      }
    });

  const clearHistory = async () => {
    try {
      const stored = await storage.getConfig();

      if (!stored.serverUrl || !stored.deviceToken) {
        showStatus("error", "Not connected");

        return;
      }

      api.setServerUrl(stored.serverUrl);
      api.setDeviceToken(stored.deviceToken);
      await api.clearHistory();
      await storage.remove("historyEventsCache");
      notify("History cleared");
      dataChanged();
      await reloadQuota({ force: true });
    } catch (error) {
      showStatus("error", `Failed to clear history: ${error.message}`);
    }
  };

  const limit = (quota?.limitMB ?? 0) * 1024 * 1024;
  const usage = quota?.usageBytes ?? 0;

  return (
    <>
      <Section
        title="Sync preferences"
        description="Control how aggressively this browser pushes and pulls tab state."
      >
        <CheckboxField
          label="Enable tab synchronization"
          checked={settings.syncEnabled}
          onCheckedChange={(syncEnabled) => save({ syncEnabled })}
        />
        <SelectField
          label="Background sync interval"
          value={String(settings.syncInterval)}
          options={INTERVALS}
          onValueChange={(value) => save({ syncInterval: Number(value) })}
          help="The extension runs a timer at this interval while the background service worker is awake (e.g. every 5s if selected). Browsers can suspend that worker; a separate backup alarm (at least 1 minute) is also scheduled. Real-time mode still pushes on tab changes when enabled."
        />
        <CheckboxField
          label="Use real-time sync (WebSocket / SSE)"
          checked={settings.enableRealtime}
          onCheckedChange={(enableRealtime) => save({ enableRealtime })}
        />
        <CheckboxField
          label="Show sync notifications"
          checked={settings.enableNotifications}
          onCheckedChange={(enableNotifications) =>
            save({ enableNotifications })
          }
        />
        <Actions>
          <Button onClick={syncNow}>Sync now</Button>
        </Actions>
      </Section>

      <Section title="Status">
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Status</dt>
          <dd>{statusText(sync)}</dd>
          <dt className="text-muted-foreground">Queued events</dt>
          <dd>{sync?.queued ?? 0}</dd>
          <dt className="text-muted-foreground">Last sync</dt>
          <dd>{formatDateTime(sync?.syncState?.lastSyncTime)}</dd>
          <dt className="text-muted-foreground">Server</dt>
          <dd
            className={
              sync?.syncState?.serverReachable === false
                ? "text-destructive"
                : ""
            }
          >
            {serverText(sync?.syncState)}
          </dd>
        </dl>
      </Section>

      <Section
        title="Storage quota"
        description={
          <>
            Server-side limit for your synced account. The bar uses a running
            quota counter; the breakdown below counts real{" "}
            <code>tab_history</code> rows and each row's stored size estimate
            (URL/title/favicon, not full SQLite overhead).
          </>
        }
      >
        <div className="bg-muted h-2 overflow-hidden rounded-full">
          <div
            className="bg-primary h-full"
            style={{ width: `${quotaBarPercent(usage, limit)}%` }}
          />
        </div>
        <p className="text-sm">
          {quota
            ? `${formatQuotaSizeLabel(usage)} of ${formatQuotaSizeLabel(limit)} used`
            : "- of - used"}
        </p>
        {quota ? <QuotaBreakdown quota={quota} /> : null}
        <Actions>
          <Button
            variant="outline"
            onClick={() => reloadQuota({ force: true })}
          >
            Refresh quota
          </Button>
          <Button variant="destructive" onClick={clearHistory}>
            Clear local history
          </Button>
        </Actions>
      </Section>
    </>
  );
};
