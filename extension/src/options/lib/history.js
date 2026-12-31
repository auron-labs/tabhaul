const HISTORY_OVERLAP_MS = 90_000;
const UPDATE_BURST_MS = 6000;
const SESSION_OPEN_WINDOW_MS = 120_000;
const TAB_EVENT_TYPES = new Set(["create", "update", "close"]);

export const eventTime = (event) => {
  const time = new Date(event.occurred_at || event.occurredAt || 0).getTime();

  return Number.isFinite(time) ? time : 0;
};

export const eventType = (event) => event.event_type || event.eventType || "";

export const deviceIdOf = (row) => String(row.device_id || row.deviceId || "");

export const correlationId = (row) =>
  String(
    row.tab_correlation_id || row.tabCorrelationId || row.tabCorrelationID || ""
  ).trim();

const urlOf = (row) => String(row.url || "").trim();

const overlapsTabEvent = (history, other) => {
  if (!TAB_EVENT_TYPES.has(eventType(other).toLowerCase())) {
    return false;
  }

  if (
    deviceIdOf(other) !== deviceIdOf(history) ||
    urlOf(other) !== urlOf(history) ||
    Math.abs(eventTime(other) - eventTime(history)) > HISTORY_OVERLAP_MS
  ) {
    return false;
  }

  const own = correlationId(history);
  const theirs = correlationId(other);

  return !(own && theirs && own !== theirs);
};

/**
 * Display-only filter for raw tab_history rows: drops browser backfill that
 * overlaps live tab telemetry and collapses rapid duplicate updates. Exports
 * keep the full rows.
 */
export const dedupeRawEvents = (items) => {
  const visible = items.filter(
    (item) =>
      eventType(item).toLowerCase() !== "history" ||
      !urlOf(item) ||
      !items.some((other) => other !== item && overlapsTabEvent(item, other))
  );

  const lastKeptUpdate = new Map();

  return visible.filter((item) => {
    if (eventType(item).toLowerCase() !== "update") {
      return true;
    }

    const key = `${deviceIdOf(item)}|${correlationId(item) || "__noid__"}|${urlOf(item)}`;
    const time = eventTime(item);
    const newer = lastKeptUpdate.get(key);

    if (
      newer !== undefined &&
      newer >= time &&
      newer - time < UPDATE_BURST_MS
    ) {
      return false;
    }

    lastKeptUpdate.set(key, time);

    return true;
  });
};

export const filterByFocusedTab = (items, focus) => {
  if (!focus?.deviceId) {
    return items;
  }

  return items.filter((item) => {
    if (deviceIdOf(item) !== focus.deviceId) {
      return false;
    }

    if (focus.tabIdHash) {
      return correlationId(item) === focus.tabIdHash;
    }

    return (
      (item.url || "") === (focus.url || "") &&
      (item.window_id ?? item.windowId ?? 0) === (focus.windowId ?? 0)
    );
  });
};

/** One group per tab, most recently active first; events oldest first. */
export const groupEventsByTab = (items) => {
  const groups = new Map();

  for (const [index, item] of items.entries()) {
    const device = deviceIdOf(item) || "unknown";
    const tab = correlationId(item) || `__noid__${item.id || index}`;
    const key = `${device}|${tab}`;

    if (!groups.has(key)) {
      groups.set(key, { device, events: [], key, tab });
    }

    groups.get(key).events.push(item);
  }

  return [...groups.values()]
    .map((group) => {
      const events = group.events.toSorted(
        (a, b) => eventTime(a) - eventTime(b)
      );

      return { ...group, events, latest: eventTime(events.at(-1)) };
    })
    .toSorted((a, b) => b.latest - a.latest);
};

const isBackfill = (row) => correlationId(row).startsWith("hist:");

const openedAt = (row) =>
  new Date(row.opened_at || row.openedAt || Number.NaN).getTime();

/** Hides history-backfill sessions that duplicate a real tab session. */
export const dedupeSessions = (sessions) =>
  sessions.filter(
    (row) =>
      !isBackfill(row) ||
      !urlOf(row) ||
      !sessions.some(
        (other) =>
          !isBackfill(other) &&
          deviceIdOf(other) === deviceIdOf(row) &&
          urlOf(other) === urlOf(row) &&
          Math.abs(openedAt(other) - openedAt(row)) <= SESSION_OPEN_WINDOW_MS
      )
  );

export const isSessionOpen = (row) =>
  row.is_open === true || row.isOpen === true;

export const filterSessions = (rows, filters) => {
  const title = filters.title.trim().toLowerCase();
  const url = filters.url.trim().toLowerCase();
  const device = filters.device.trim().toLowerCase();

  return rows.filter((row) => {
    const closed = row.closed_at || row.closedAt;
    const open = isSessionOpen(row);

    return (
      (!title || (row.title || "").toLowerCase().includes(title)) &&
      (!url || (row.url || "").toLowerCase().includes(url)) &&
      (!device || deviceIdOf(row).toLowerCase().includes(device)) &&
      (filters.status !== "open" || open) &&
      (filters.status !== "had_close" || Boolean(closed)) &&
      (filters.status !== "no_close_not_open" || !(closed || open))
    );
  });
};
