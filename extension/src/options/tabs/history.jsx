/* global logger */
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { Actions, Section, SelectField, TextField } from "../components";
import { downloadJson } from "../lib/ext";
import { formatShortDateTime, truncate } from "../lib/format";
import {
  correlationId,
  dedupeSessions,
  deviceIdOf,
  filterSessions,
  isSessionOpen,
} from "../lib/history";
import { useOptions } from "../options-context";

const PAGE_SIZE = 100;

const bindFields = (state, setState) => (name) => ({
  onValueChange: (value) =>
    setState((current) => ({ ...current, [name]: value })),
  value: state[name],
});

const sessionStatus = (row) => {
  if (row.closed_at || row.closedAt) {
    return "Closed (event)";
  }

  return isSessionOpen(row) ? "Open" : "Not open";
};

const SessionRow = ({ row }) => {
  const { deviceLabel } = useOptions();
  const device = deviceIdOf(row);
  const correlation = correlationId(row);
  const url = row.url || "";

  return (
    <TableRow>
      <TableCell className="max-w-64 whitespace-normal">{row.title}</TableCell>
      <TableCell className="max-w-96 min-w-64 break-all whitespace-normal">
        <a
          className="hover:underline"
          href={url || "#"}
          target="_blank"
          rel="noopener noreferrer"
          title={url || undefined}
        >
          {truncate(url, 150)}
        </a>
      </TableCell>
      <TableCell title={device}>{deviceLabel(device)}</TableCell>
      <TableCell className="font-mono text-xs">
        {formatShortDateTime(row.opened_at || row.openedAt)}
      </TableCell>
      <TableCell className="font-mono text-xs">
        {formatShortDateTime(row.last_active_at || row.lastActiveAt)}
      </TableCell>
      <TableCell className="font-mono text-xs">
        {formatShortDateTime(row.closed_at || row.closedAt)}
      </TableCell>
      <TableCell>{sessionStatus(row)}</TableCell>
      <TableCell>{row.event_count ?? row.eventCount ?? "—"}</TableCell>
      <TableCell className="font-mono text-xs" title={correlation}>
        {truncate(correlation, 14)}
      </TableCell>
    </TableRow>
  );
};

export const HistoryTab = ({ active }) => {
  const { api, deviceOptions, notify, storage } = useOptions();

  const [query, setQuery] = useState({
    closedFrom: "",
    closedTo: "",
    deviceId: "",
    openedFrom: "",
    openedTo: "",
    sort: "opened_desc",
    status: "all",
    title: "",
    url: "",
  });

  const [filters, setFilters] = useState({
    device: "",
    status: "",
    title: "",
    url: "",
  });

  const [page, setPage] = useState({
    message: "Load a page to see results.",
    offset: 0,
    rows: [],
    total: 0,
  });

  const latestQuery = useRef(query);

  useEffect(() => {
    latestQuery.current = query;
  });

  const load = useCallback(
    async (offset = 0) => {
      if (!api.isConfigured()) {
        notify("Connect a device first");

        return;
      }

      setPage((current) => ({ ...current, message: "Loading…", offset }));

      try {
        const config = await storage.getConfig();
        api.setServerUrl(config.serverUrl);
        api.setDeviceToken(config.deviceToken);

        const options = Object.fromEntries(
          Object.entries(latestQuery.current).map(([key, value]) => [
            key,
            value.trim() || undefined,
          ])
        );

        const response = await api.getHistorySessions({
          ...options,
          limit: PAGE_SIZE,
          offset,
          status: options.status === "all" ? undefined : options.status,
        });

        const sessions = Array.isArray(response.sessions)
          ? response.sessions
          : [];

        const rows = dedupeSessions(sessions);

        const total = response.total ?? sessions.length;

        const hidden = sessions.length - rows.length;

        const hiddenNote =
          hidden > 0
            ? ` ${hidden} history-only row(s) hidden on this page (same URL/device/time as a tab session).`
            : "";

        setPage({
          message: `Showing ${rows.length} of ${total} rows (offset ${offset}). Table filters narrow this page only.${hiddenNote}`,
          offset,
          rows,
          total,
        });
      } catch (error) {
        logger.warn("Failed to load tab sessions:", error);
        setPage({
          message: `Error: ${error?.message || error}`,
          offset,
          rows: [],
          total: 0,
        });
      }
    },
    [api, notify, storage]
  );

  useEffect(() => {
    if (active) {
      void load();
    }
  }, [active, load]);

  const bindQuery = bindFields(query, setQuery);
  const bindFilter = bindFields(filters, setFilters);
  const rows = filterSessions(page.rows, filters);

  const exportSessions = async () => {
    if (page.rows.length === 0) {
      notify("Load sessions first");

      return;
    }

    await downloadJson(page.rows, "keepsync-tab-sessions.json");
  };

  return (
    <Section
      title="Tab history across devices"
      description={
        <>
          Each row is one browser tab over its lifetime: when it first appeared
          in sync, last activity, a close timestamp when the extension recorded
          a tab close, and whether it still appears in the current snapshot.
          Rows with correlation <code>hist:…</code> come from browser history
          backfill; when the same URL also has a normal tab session on this
          page, the backfill row is hidden. Clear / export here affects{" "}
          <strong>server-stored</strong> history only.
        </>
      }
    >
      <h3 className="font-medium">Server query</h3>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SelectField
          label="Device"
          options={deviceOptions}
          {...bindQuery("deviceId")}
        />
        <SelectField
          label="Status"
          options={[
            ["all", "All"],
            ["open", "Still open"],
            ["closed", "Not open"],
          ]}
          {...bindQuery("status")}
        />
        <TextField
          label="Title contains"
          type="search"
          placeholder="Server filter"
          {...bindQuery("title")}
        />
        <TextField
          label="URL contains"
          type="search"
          placeholder="Server filter"
          {...bindQuery("url")}
        />
        <TextField
          label="Opened from"
          placeholder="ISO datetime"
          {...bindQuery("openedFrom")}
        />
        <TextField
          label="Opened to"
          placeholder="optional"
          {...bindQuery("openedTo")}
        />
        <TextField
          label="Closed from"
          placeholder="close event time"
          {...bindQuery("closedFrom")}
        />
        <TextField
          label="Closed to"
          placeholder="optional"
          {...bindQuery("closedTo")}
        />
        <SelectField
          label="Sort"
          options={[
            ["opened_desc", "Opened · newest first"],
            ["opened_asc", "Opened · oldest first"],
            ["last_active_desc", "Last active · newest"],
            ["last_active_asc", "Last active · oldest"],
            ["closed_desc", "Closed · newest"],
            ["closed_asc", "Closed · oldest"],
          ]}
          {...bindQuery("sort")}
        />
      </div>
      <Actions>
        <Button onClick={() => load()}>Load from server</Button>
        <Button variant="outline" onClick={exportSessions}>
          Export JSON
        </Button>
      </Actions>

      <h3 className="font-medium">Table filters</h3>
      <p className="text-muted-foreground text-sm">
        Applied to the rows already loaded in this page (no extra server
        request).
      </p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <TextField
          label="Title"
          type="search"
          placeholder="contains…"
          {...bindFilter("title")}
        />
        <TextField
          label="URL"
          type="search"
          placeholder="contains…"
          {...bindFilter("url")}
        />
        <TextField
          label="Device contains"
          type="search"
          placeholder="id substring"
          {...bindFilter("device")}
        />
        <SelectField
          label="Status"
          options={[
            ["", "Any"],
            ["open", "Open"],
            ["had_close", "Had close event"],
            ["no_close_not_open", "No close event & not open"],
          ]}
          {...bindFilter("status")}
        />
      </div>

      <p role="status" className="text-muted-foreground text-sm">
        {page.message}
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            {[
              "Title",
              "URL",
              "Device",
              "Opened",
              "Last active",
              "Closed (telemetry)",
              "Status",
              "Events",
              "Correlation",
            ].map((heading) => (
              <TableHead key={heading}>{heading}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={9} className="text-center">
                No rows (try Load from server or relax filters).
              </TableCell>
            </TableRow>
          ) : null}
          {rows.map((row, index) => (
            <SessionRow key={row.id ?? index} row={row} />
          ))}
        </TableBody>
      </Table>
      <Actions>
        <Button
          variant="outline"
          onClick={() => load(Math.max(0, page.offset - PAGE_SIZE))}
        >
          Previous page
        </Button>
        <Button
          variant="outline"
          onClick={() =>
            load(
              Math.min(
                Math.max(0, page.total - PAGE_SIZE),
                page.offset + PAGE_SIZE
              )
            )
          }
        >
          Next page
        </Button>
      </Actions>
    </Section>
  );
};
