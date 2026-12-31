/* oxlint-disable unicorn/prefer-module, node/global-require -- Jest loads the scripts as CommonJS. */

require("../shared/api-client.js");

require("../shared/storage.js");

require("../src/background/tab-manager.js");

require("../src/background/sync-manager.js");

const json = (status, body) => ({
  ok: status < 400,
  status,
  headers: { get: () => "application/json" },
  json: () => Promise.resolve(body),
});

// Each inline favicon alone would push 100 events far past the 2 MiB limit,
// and the titles force the queue into more than one request.
const queue = () =>
  Array.from({ length: 100 }, (_, i) => ({
    eventType: "update",
    url: `https://example.com/${i}`,
    title: "t".repeat(20_000),
    faviconUrl: `data:image/png;base64,${"A".repeat(40_000)}`,
    tabCorrelationId: `tab-${i}`,
    occurredAt: "2026-12-30T00:00:00.000Z",
  }));

describe("queued event upload", () => {
  let stored;
  let uploads;
  let onUpload;
  let storage;
  let sync;

  beforeEach(() => {
    jest.useFakeTimers();
    stored = {
      config: {
        serverUrl: "http://localhost:8787",
        deviceToken: "token",
        historyBackfillEnabled: false,
      },
      queuedEvents: queue(),
    };
    browser.storage.local.get.mockImplementation((key) =>
      Promise.resolve({ [key]: stored[key] })
    );
    browser.storage.local.set.mockImplementation((values) => {
      Object.assign(stored, values);

      return Promise.resolve();
    });
    browser.windows.getAll = () => Promise.resolve([]);

    uploads = [];
    onUpload = () =>
      json(200, { acknowledged: true, applied_count: 1, server_version: 1 });
    global.fetch = jest.fn((url, options) => {
      if (!url.endsWith("/tabs/events")) {
        return Promise.resolve(json(200, { devices: [], items: [] }));
      }

      uploads.push(options.body);

      return Promise.resolve(onUpload());
    });

    storage = new StorageManager();
    const apiClient = new APIClient();
    apiClient.setServerUrl("http://localhost:8787");
    apiClient.setDeviceToken("token");
    const service = { storage, apiClient, isRestrictedUrl: () => false };
    service.tabManager = new TabManager(service);
    sync = new SyncManager(service);
  });

  afterEach(() => jest.useRealTimers());

  const sentUrls = () =>
    uploads.flatMap((body) => JSON.parse(body).events.map((e) => e.url));

  test("sends a large queue in order, in requests the server accepts", async () => {
    await sync.performSync();

    expect(uploads.length).toBeGreaterThan(1);
    expect(Math.max(...uploads.map((body) => body.length))).toBeLessThan(
      2 * 1024 * 1024
    );
    expect(uploads.join("")).not.toContain("data:image");
    expect(sentUrls()).toEqual(queue().map((e) => e.url));
    expect(await storage.getQueuedEvents()).toEqual([]);
  });

  test("keeps events the server has not accepted, including new ones", async () => {
    const late = { ...queue()[0], url: "https://example.com/late" };
    onUpload = async () => {
      if (uploads.length > 1) {
        return json(500, { error: "Database error" });
      }

      await storage.setQueuedEvents([
        ...(await storage.getQueuedEvents()),
        late,
      ]);

      return json(200, { acknowledged: true, applied_count: 1 });
    };

    await sync.performSync();

    const accepted = JSON.parse(uploads[0]).events.length;
    const kept = await storage.getQueuedEvents();
    expect(kept.map((e) => e.url)).toEqual(
      [...queue().slice(accepted), late].map((e) => e.url)
    );
  });

  test("repeated failures leave a single pending retry", async () => {
    onUpload = () => json(500, { error: "Database error" });

    await sync.performSync();
    await sync.performSync();
    await sync.performSync();
    uploads = [];
    await jest.advanceTimersByTimeAsync(sync.maxBackoffMs);

    // One timer chain: 2s, then 16s, 32s, 64s and 128s within the window.
    expect(uploads).toHaveLength(5);
  });
});
