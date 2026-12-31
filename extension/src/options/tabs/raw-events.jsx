/* global logger */
import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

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
  CheckboxField,
  Empty,
  Notice,
  Section,
  SelectField,
} from "../components";
import { downloadJson, openTab } from "../lib/ext";
import { formatDateTime, formatShortDateTime } from "../lib/format";
import {
  dedupeRawEvents,
  deviceIdOf,
  eventType,
  filterByFocusedTab,
  groupEventsByTab,
} from "../lib/history";
import { useOptions, useStorageChange } from "../options-context";

const PAGE_SIZE = 25;
const BACKGROUND_MIN_INTERVAL_MS = 55_000;
const CACHE_DEBOUNCE_MS = 4000;

/** Returns every row for the device; type and search filters apply on render. */
const fetchEvents = async ({ api, device, storage }) => {
  const config = await storage.getConfig();

  if (!config.serverUrl || !config.deviceToken) {
    return { configured: false, items: [] };
  }

  api.setServerUrl(config.serverUrl);
  api.setDeviceToken(config.deviceToken);

  const readCache = async () => {
    const cache = await storage.getHistoryEventsCache();

    const items = (cache?.items || []).filter(
      (item) => !device || deviceIdOf(item) === device
    );

    return {
      items,
      savedAt: formatShortDateTime(cache?.updatedAt, "earlier"),
    };
  };

  try {
    const response = await api.getHistory({
      deviceId: device || undefined,
      limit: 200,
    });

    const items = response?.items || [];

    if (items.length > 0) {
      // Caching a filtered list would overwrite the "all devices" one.
      if (!device) {
        await storage.setHistoryEventsCache(items);
      }

      return { configured: true, items };
    }

    const cached = await readCache();

    return cached.items.length
      ? {
          configured: true,
          fromCache: true,
          items: cached.items,
          notice: `The server returned no events. Showing last events saved in this extension (${cached.savedAt}).`,
        }
      : { configured: true, items: [] };
  } catch (error) {
    logger.warn(
      "getHistory failed; using last saved list from extension storage",
      error
    );
    const cached = await readCache();

    return {
      configured: true,
      fromCache: true,
      items: cached.items,
      notice: cached.items.length
        ? `Server unreachable. Showing last loaded events (saved in this extension, ${cached.savedAt}).`
        : null,
    };
  }
};

const emptyMessage = ({ device, filtered, result, type, search }) => {
  if (!result.configured) {
    return "Connect a device to view history.";
  }

  if (result.items.length === 0) {
    if (result.fromCache) {
      return "The server is unreachable and there is no events list in this extension's history cache. Events are written to chrome.storage.local only after a successful online load of Recent events (or a background sync that fetched /history). Reconnect and tap Refresh, or the server may have had no event rows. Clear history in Advanced only removes the local copy.";
    }

    if (type || search) {
      return "No history events to display.";
    }

    return device
      ? 'No events for this device on the server. Try "All devices", or open and switch tabs to generate events, then sync.'
      : "No tab events on the server yet. History is created from individual tab open, close, and update events, not from full snapshots. Use the browser as usual, let sync run, then Refresh. The extension only keeps a local copy in browser extension storage after a successful load; use Clear history to remove it.";
  }

  return filtered
    ? "No events match the current filters."
    : "No events in the current list for this tab. Clear the filter, pick a different device, or Refresh after more sync activity.";
};

const EventRow = ({ event }) => {
  const { notify } = useOptions();
  const type = eventType(event);
  const triggers = event.update_triggers || event.updateTriggers;

  const fromHistory =
    type === "history" || String(triggers).includes("browser_history");

  return (
    <button
      type="button"
      className="hover:bg-muted flex w-full flex-col items-start gap-1 rounded-md border p-2 text-left"
      onClick={() => openTab(event.url, notify)}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <Badge variant={type === "conflict" ? "destructive" : "secondary"}>
          {type === "history"
            ? "HISTORY (BROWSER)"
            : (type || "event").toUpperCase()}
        </Badge>
        <span className="text-muted-foreground text-xs">
          {formatDateTime(event.occurred_at, "")}
        </span>
      </span>
      <span className="text-sm">{event.title || "Untitled"}</span>
      <span className="text-muted-foreground text-xs break-all">
        {event.url}
      </span>
      {triggers ? (
        <span className="text-muted-foreground text-xs">
          {fromHistory
            ? `Source: browser history backfill (${triggers})`
            : `from onUpdated: ${triggers}`}
        </span>
      ) : null}
    </button>
  );
};

const Nest = ({ children, meta, title }) => (
  <Collapsible defaultOpen className="rounded-md border p-2">
    <CollapsibleTrigger className="group flex w-full items-center gap-2 text-left text-sm font-medium">
      <ChevronRight className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-90" />
      <span>
        {title}
        {meta ? (
          <span className="text-muted-foreground block text-xs font-normal">
            {meta}
          </span>
        ) : null}
      </span>
    </CollapsibleTrigger>
    <CollapsibleContent className="flex flex-col gap-2 pt-2">
      {children}
    </CollapsibleContent>
  </Collapsible>
);

const Timeline = ({ events }) => (
  <>
    <p className="text-muted-foreground text-xs">
      Navigation path (oldest at top, newest at bottom)
    </p>
    <ol className="flex list-decimal flex-col gap-1 pl-6">
      {events.map((event, index) => (
        <li key={event.id ?? index}>
          <TimelineStep event={event} />
        </li>
      ))}
    </ol>
  </>
);

const TimelineStep = ({ event }) => {
  const { notify } = useOptions();
  const triggers = event.update_triggers || event.updateTriggers;

  return (
    <button
      type="button"
      className="hover:bg-muted w-full rounded-md px-2 py-1 text-left"
      onClick={() => openTab(event.url, notify)}
    >
      <span className="text-muted-foreground block text-xs">
        {formatDateTime(event.occurred_at, "")} ·{" "}
        {(eventType(event) || "event").toUpperCase()}
      </span>
      <span className="block text-sm">{event.title || "Untitled"}</span>
      <span className="text-muted-foreground block text-xs break-all">
        {event.url}
      </span>
      {triggers ? (
        <span className="text-muted-foreground block text-xs">
          from onUpdated: {triggers}
        </span>
      ) : null}
    </button>
  );
};

const lastTitle = (events) => events.at(-1)?.title || "Untitled";

const EventList = ({ items, limit, mode }) => {
  const { deviceLabel } = useOptions();

  if (mode === "timeline") {
    return items
      .slice(0, limit)
      .map((event, index) => (
        <EventRow key={event.id ?? index} event={event} />
      ));
  }

  const groups = groupEventsByTab(items).slice(0, limit);

  if (mode === "byTab") {
    return groups.map(({ events, key, tab }) => {
      const id = tab.startsWith("__noid__")
        ? "No tab id in events"
        : `id ${tab.slice(0, 18)}${tab.length > 18 ? "…" : ""}`;

      return (
        <Nest
          key={key}
          title={lastTitle(events)}
          meta={`${events.length} step(s) · ${id} · last row is current page`}
        >
          <Timeline events={events} />
        </Nest>
      );
    });
  }

  const byDevice = Map.groupBy(groups, (group) => group.device);

  return [...byDevice.keys()].toSorted().map((device) => (
    <Nest key={device} title={deviceLabel(device)}>
      {byDevice.get(device).map(({ events, key }) => (
        <Nest
          key={key}
          title={`${lastTitle(events)} · ${events.length} step(s)`}
        >
          <Timeline events={events} />
        </Nest>
      ))}
    </Nest>
  ));
};

export const RawEvents = ({ active }) => {
  const {
    api,
    dataVersion,
    deviceOptions,
    focus,
    notify,
    prefs,
    savePreferences,
    setFocus,
    storage,
  } = useOptions();

  const [device, setDevice] = useState("");
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [result, setResult] = useState(null);
  const lastBackgroundFetch = useRef(0);
  const debounce = useRef(null);
  const latestRequest = useRef(0);

  // Picking a tab in the Tabs list narrows this list to that tab.
  const [appliedFocus, setAppliedFocus] = useState(focus);

  if (focus !== appliedFocus) {
    setAppliedFocus(focus);

    if (focus) {
      setDevice(focus.deviceId);
      setSearch("");
      setLimit(PAGE_SIZE);
    }
  }

  const reload = useCallback(
    async ({ background = false } = {}) => {
      if (background) {
        if (
          Date.now() - lastBackgroundFetch.current <
          BACKGROUND_MIN_INTERVAL_MS
        ) {
          return;
        }

        lastBackgroundFetch.current = Date.now();
      } else {
        setResult(null);
      }

      latestRequest.current += 1;
      const request = latestRequest.current;

      try {
        const next = await fetchEvents({ api, device, storage });

        if (request === latestRequest.current) {
          setResult(next);
        }
      } catch (error) {
        logger.error("Failed to load history events:", error);

        if (!background && request === latestRequest.current) {
          setResult({ error: "Failed to load history.", items: [] });
        }
      }
    },
    [api, device, storage]
  );

  useEffect(() => {
    if (active) {
      reload();
    }

    return () => clearTimeout(debounce.current);
  }, [active, dataVersion, reload]);

  useStorageChange((changes) => {
    if (active && changes.historyEventsCache) {
      clearTimeout(debounce.current);
      debounce.current = setTimeout(
        () => reload({ background: true }),
        CACHE_DEBOUNCE_MS
      );
    }
  });

  const mode = ["byTab", "tree"].includes(prefs.historyViewMode)
    ? prefs.historyViewMode
    : "timeline";

  const dedupe = prefs.historyDedupeDisplay !== false;
  const term = search.trim().toLowerCase();

  const matching = (result?.items || []).filter(
    (item) =>
      (!type || eventType(item) === type) &&
      (!term ||
        `${item.title || ""} ${item.url || ""}`.toLowerCase().includes(term))
  );

  const focused = filterByFocusedTab(matching, focus);
  const items = dedupe ? dedupeRawEvents(focused) : focused;

  const total =
    mode === "timeline" ? items.length : groupEventsByTab(items).length;

  const exportEvents = async () => {
    if (matching.length === 0) {
      notify("No history to export");

      return;
    }

    await downloadJson(matching, "keepsync-history.json");
  };

  const savePreference = async (update) => {
    setLimit(PAGE_SIZE);
    await savePreferences(update);
  };

  return (
    <Section
      title="Raw tab events"
      description={
        <>
          Fine-grained rows from <code>tab_history</code> (create / update /
          close, history API backfill, and conflicts). <strong>Focus</strong>{" "}
          (tab activated) updates live <code>tabs_current</code> / ordering but
          is not stored here. For the cross-device session table, use the{" "}
          <strong>History</strong> tab.
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField
          label="Device"
          options={deviceOptions}
          value={device}
          onValueChange={(value) => {
            setDevice(value);
            setLimit(PAGE_SIZE);
            setFocus(null);
          }}
        />
        <SelectField
          label="Event type"
          options={[
            ["", "All events"],
            ["create", "Tab created"],
            ["update", "Tab updated"],
            ["close", "Tab closed"],
            ["conflict", "Conflict"],
          ]}
          value={type}
          onValueChange={(value) => {
            setType(value);
            setLimit(PAGE_SIZE);
          }}
        />
        <SelectField
          label="Layout"
          options={[
            ["timeline", "Timeline (newest first)"],
            ["byTab", "By tab (navigation path)"],
            ["tree", "Tree (device → tab → path)"],
          ]}
          value={mode}
          onValueChange={(historyViewMode) =>
            savePreference({ historyViewMode })
          }
        />
      </div>
      <CheckboxField
        label="Hide overlapping / noisy rows in the list below"
        checked={dedupe}
        onCheckedChange={(historyDedupeDisplay) =>
          savePreference({ historyDedupeDisplay })
        }
        help={
          <>
            Drops browser history backfill (<code>history</code>) when a tab
            sync row exists for the same URL on that device within ~90s, and
            collapses same-tab same-URL <code>update</code> bursts within 6s
            (same idea as the server, for rows the server already stored).
          </>
        }
      />
      <Actions>
        <Button variant="outline" onClick={() => reload()}>
          Refresh
        </Button>
        <Button variant="outline" onClick={exportEvents}>
          Export JSON
        </Button>
      </Actions>
      <p className="text-muted-foreground text-sm">
        <strong>Conflict</strong> — an update from this device was not applied
        because the server already had a newer state. While a tab is loading,
        the extension merges to one update per URL.
      </p>
      <Notice>{result?.notice}</Notice>
      {focus ? (
        <Notice>
          Filtered to this tab: {focus.title || focus.url || "this tab"}. Shows
          this tab's navigation chain (same tab id).{" "}
          <Button variant="link" size="xs" onClick={() => setFocus(null)}>
            Show all events
          </Button>
        </Notice>
      ) : null}
      <Input
        type="search"
        aria-label="Search raw events"
        placeholder="Search raw events"
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setLimit(PAGE_SIZE);
        }}
      />
      <div className="flex max-h-[32rem] flex-col gap-2 overflow-y-auto">
        {result === null ? <Empty>Loading…</Empty> : null}
        {result && items.length === 0 ? (
          <Empty>
            {result.error ||
              emptyMessage({
                device,
                filtered: matching.length === 0,
                result,
                search: term,
                type,
              })}
          </Empty>
        ) : null}
        <EventList items={items} limit={limit} mode={mode} />
      </div>
      {total > limit ? (
        <Actions>
          <Button variant="outline" onClick={() => setLimit(limit + PAGE_SIZE)}>
            See more
          </Button>
        </Actions>
      ) : null}
    </Section>
  );
};
