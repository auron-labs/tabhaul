/**
 * @jest-environment jsdom
 */

require("../src/background/sync-manager.js");

describe("SyncManager realtime pulls", () => {
  let api;
  let sync;

  beforeEach(async () => {
    jest.useFakeTimers();
    api = {
      uploadSnapshot: jest.fn(async () => ({
        acknowledged: true,
        server_version: 5,
      })),
      getCurrentTabs: jest.fn(async () => ({
        devices: [
          {
            device_id: "other",
            version: 4,
            tabs: [{ url: "https://example.com" }],
          },
        ],
      })),
      getHistory: jest.fn(async () => ({ items: [] })),
    };
    let remoteTabs = [];
    sync = new SyncManager({
      apiClient: api,
      storage: {
        getConfig: async () => ({
          serverUrl: "http://localhost:8787",
          deviceToken: "token",
          historyBackfillEnabled: false,
        }),
        setSyncState: async () => {},
        getRemoteTabs: async () => remoteTabs,
        setRemoteTabs: async (devices) => {
          remoteTabs = devices;
        },
      },
      tabManager: {
        getQueuedEvents: async () => [],
        captureCurrentSnapshot: async () => [
          { tabId: 1, url: "https://local.example", title: "Local" },
        ],
      },
    });
    await sync.performSync();
    api.uploadSnapshot.mockClear();
    api.getCurrentTabs.mockClear();
  });

  afterEach(() => jest.useRealTimers());

  test("fetches the announced change without uploading, even just after another pull", async () => {
    await sync.pullRemoteChange();

    expect(api.getCurrentTabs).toHaveBeenCalledTimes(1);
    // An incremental pull from our own version (5) would miss the change at 4.
    expect(api.getCurrentTabs).toHaveBeenCalledWith(0);
    expect(api.uploadSnapshot).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(10 * sync.debounceMs);
    expect(api.getCurrentTabs).toHaveBeenCalledTimes(1);
  });

  test("pulls again when a change is announced during a sync", async () => {
    let finishPull;
    api.getCurrentTabs.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishPull = () => resolve({ devices: [] });
        })
    );
    const firstPull = sync.pullRemoteChange();
    await jest.advanceTimersByTimeAsync(0);

    await sync.pullRemoteChange();
    expect(api.getCurrentTabs).toHaveBeenCalledTimes(1);

    finishPull();
    await firstPull;
    await jest.advanceTimersByTimeAsync(sync.debounceMs);
    expect(api.getCurrentTabs).toHaveBeenCalledTimes(2);
  });
});

describe("offscreen WebSocket", () => {
  const sockets = [];
  let send;

  beforeAll(() => {
    global.WebSocket = class {
      static OPEN = 1;
      constructor(url) {
        this.url = url;
        this.readyState = 0;
        sockets.push(this);
      }
      open() {
        this.readyState = 1;
        this.onopen();
      }
      close() {
        this.readyState = 3;
      }
    };
    require("../src/offscreen/offscreen.js");
    const listener = browser.runtime.onMessage.addListener.mock.calls.at(-1)[0];
    send = (message) => {
      let response;
      listener(message, {}, (r) => {
        response = r;
      });

      return response;
    };
  });

  const start = (deviceToken) =>
    send({
      type: "START_WEBSOCKET",
      serverUrl: "http://localhost:8787",
      deviceToken,
    });

  test("restarts leave exactly one live socket", () => {
    jest.useFakeTimers();
    start("a");
    sockets[0].open();

    start("a");
    expect(sockets).toHaveLength(1);

    start("b");
    sockets[1].open();
    sockets[0].onclose();
    jest.advanceTimersByTime(120_000);

    expect(sockets).toHaveLength(2);
    expect(send({ type: "WS_STATUS" }).open).toBe(true);
    jest.useRealTimers();
  });
});
