/* global detectBrowser, formatQuotaSizeLabel, logger */
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import {
  Actions,
  CheckboxField,
  Section,
  SelectField,
  TextField,
} from "../components";
import { downloadJson, ext } from "../lib/ext";
import { useOptions } from "../options-context";
import { Devices } from "./devices";
import { RawEvents } from "./raw-events";

const clampTabs = (value) =>
  Math.max(10, Math.min(100, Math.trunc(Number(value)) || 50));

const Appearance = () => {
  const { prefs, savePreferences, theme } = useOptions();

  const [maxTabs, setMaxTabs] = useState(
    String(clampTabs(prefs.maxTabsPerDevice))
  );

  const commitMaxTabs = async () => {
    const next = clampTabs(maxTabs);
    setMaxTabs(String(next));

    if (next !== prefs.maxTabsPerDevice) {
      await savePreferences({ maxTabsPerDevice: next });
    }
  };

  return (
    <Section title="Appearance">
      <SelectField
        label="Theme"
        options={[
          ["auto", "Follow system"],
          ["light", "Light"],
          ["dark", "Dark"],
        ]}
        value={theme.mode}
        onValueChange={theme.setTheme}
      />
      <CheckboxField
        label="Show favicons in tab lists"
        checked={prefs.showFavicons !== false}
        onCheckedChange={(showFavicons) => savePreferences({ showFavicons })}
      />
      <CheckboxField
        label="Compact popup layout"
        checked={Boolean(prefs.compactView)}
        onCheckedChange={(compactView) => savePreferences({ compactView })}
      />
      <TextField
        label="Max tabs to show per device"
        type="number"
        min="10"
        max="100"
        value={maxTabs}
        onValueChange={setMaxTabs}
        onBlur={commitMaxTabs}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            void commitMaxTabs();
          }
        }}
      />
    </Section>
  );
};

const Data = () => {
  const { api, confirm, notify, storage } = useOptions();
  const fileInput = useRef(null);

  const purgeServerData = async () => {
    const config = await storage.getConfig();

    if (!config.serverUrl || !config.deviceToken) {
      notify("Not connected");

      return;
    }

    api.setServerUrl(config.serverUrl);
    api.setDeviceToken(config.deviceToken);

    try {
      await api.purgeSyncedData();
      await storage.remove("cachedQuotaResponse");
      await storage.remove("historyEventsCache");
      await storage.setRemoteTabs([]);
      notify("Server data deleted");
    } catch (error) {
      notify(`Delete failed: ${error?.message || error}`);
    }
  };

  const clearLocalData = async () => {
    const config = await storage.getConfig();
    const info = await storage.getDeviceInfo();

    if (config.serverUrl && config.deviceToken && info?.id) {
      api.setServerUrl(config.serverUrl);
      api.setDeviceToken(config.deviceToken);

      try {
        await api.revokeDevice(info.id);
      } catch (error) {
        logger.warn(
          "Revoke before local clear failed (continuing with local wipe):",
          error
        );
      }
    }

    try {
      await storage.clear();
      window.location.reload();
    } catch (error) {
      notify(`Clear failed: ${error?.message || error}`);
    }
  };

  const exportData = async () => {
    try {
      await downloadJson(
        await storage.exportData(),
        "keepsync-extension-backup.json"
      );
      notify("Export started");
    } catch (error) {
      notify(`Export failed: ${error?.message || error}`);
    }
  };

  const importData = async (event) => {
    const input = event.target;
    const [file] = input.files;

    if (!file) {
      return;
    }

    try {
      await storage.importData(JSON.parse(await file.text()));
      notify("Data imported — reload this page");
    } catch (error) {
      notify(`Import failed: ${error?.message || error}`);
    } finally {
      input.value = "";
    }
  };

  return (
    <Section title="Data">
      <Actions>
        <Button variant="outline" onClick={exportData}>
          Export all data
        </Button>
        <Button variant="outline" onClick={() => fileInput.current.click()}>
          Import data
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept=".json"
          className="hidden"
          onChange={importData}
        />
        <Button
          variant="destructive"
          onClick={() =>
            confirm({
              body: (
                <p>
                  This removes <strong>all</strong> tab history, live tab
                  snapshots, and the bookmark tree stored on the server for your
                  account. Your devices stay paired. You cannot undo this.
                </p>
              ),
              confirmLabel: "Delete server data",
              onConfirm: purgeServerData,
              title: "Delete synced data on server?",
            })
          }
        >
          Delete all synced data on server…
        </Button>
        <Button
          variant="destructive"
          onClick={() =>
            confirm({
              body: (
                <>
                  <p>
                    Everything stored by the extension in this browser will be
                    removed (settings, caches, credentials).
                  </p>
                  <p>
                    If you are connected, this device is{" "}
                    <strong>revoked on the server</strong> first when possible.
                    You will need to pair again unless you import a backup.
                  </p>
                </>
              ),
              confirmLabel: "Clear local data",
              onConfirm: clearLocalData,
              title: "Clear all local data?",
            })
          }
        >
          Clear all local data
        </Button>
      </Actions>
    </Section>
  );
};

const readDiagnostics = async (storage) => {
  const { version } = ext.runtime.getManifest();
  const browserLine = `${detectBrowser()} · ${navigator.userAgent.slice(0, 120)}`;
  let storageBytes = await storage.getStorageUsage();

  if (storageBytes === null) {
    const all = await ext.storage.local.get(null);
    storageBytes = new Blob([JSON.stringify(all)]).size;
  }

  return { browserLine, storageBytes, updatedAt: Date.now(), version };
};

const Diagnostics = ({ active }) => {
  const { notify, storage } = useOptions();
  const [info, setInfo] = useState(null);

  const reload = useCallback(async () => {
    try {
      const next = await readDiagnostics(storage);
      setInfo(next);
      await storage.set("diagnosticsSnapshot", next);
    } catch (error) {
      logger.warn("refreshDiagnostics:", error);
      setInfo(await storage.get("diagnosticsSnapshot", null));
    }
  }, [storage]);

  useEffect(() => {
    if (active) {
      void reload();
    }
  }, [active, reload]);

  const viewErrorLog = async () => {
    const log = await storage.getErrorLog();
    const view = window.open("", "_blank");

    if (!view) {
      notify("Popup blocked");

      return;
    }

    const pre = view.document.createElement("pre");
    pre.textContent = JSON.stringify(log, null, 2);
    view.document.body.append(pre);
  };

  return (
    <Section title="Diagnostics">
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Extension version</dt>
        <dd>{info?.version || "—"}</dd>
        <dt className="text-muted-foreground">Browser</dt>
        <dd className="break-all">{info?.browserLine || "—"}</dd>
        <dt className="text-muted-foreground">Storage used</dt>
        <dd>{info ? formatQuotaSizeLabel(info.storageBytes) : "—"}</dd>
      </dl>
      <Actions>
        <Button variant="outline" onClick={viewErrorLog}>
          View error log
        </Button>
        <Button
          variant="outline"
          onClick={async () => {
            await storage.clearErrorLog();
            notify("Error log cleared");
          }}
        >
          Clear error log
        </Button>
      </Actions>
    </Section>
  );
};

export const AdvancedTab = ({ active }) => (
  <>
    <RawEvents active={active} />
    <Devices />
    <Appearance />
    <Data />
    <Diagnostics active={active} />
  </>
);
