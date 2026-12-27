// Offscreen document script (Chrome) - manages WebSocket connections
/* global chrome */
logger.log("Offscreen document loaded");

const ext = typeof browser === "undefined" ? chrome : browser;
let socket = null;
let config = null;
let reconnectTimer = null;
let backoffMs = 5000;

function buildWebSocketUrl(serverUrl, deviceToken) {
  const wsBase = serverUrl.replace(/^https?:/, (match) =>
    match === "https:" ? "wss:" : "ws:"
  );

  return `${wsBase.replace(/\/$/, "")}/realtime/ws?token=${encodeURIComponent(deviceToken)}`;
}

function scheduleReconnect() {
  if (reconnectTimer) {
    return;
  }

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    backoffMs = Math.min(backoffMs * 2, 60_000);
    connect();
  }, backoffMs);
}

function connect() {
  if (!config?.serverUrl || !config?.deviceToken) {
    return;
  }

  const wsUrl = buildWebSocketUrl(config.serverUrl, config.deviceToken);
  let ws;

  try {
    ws = new WebSocket(wsUrl);
  } catch (error) {
    logger.warn("Failed to create WebSocket:", error);
    scheduleReconnect();

    return;
  }

  socket = ws;

  ws.onopen = () => {
    backoffMs = 5000;
    logger.log("WebSocket connected");
  };

  ws.onmessage = (event) => {
    if (!event?.data) {
      return;
    }

    if (
      String(event.data).includes('"ping"') ||
      String(event.data).includes('"connected"')
    ) {
      return;
    }

    ext.runtime
      .sendMessage({ type: "REALTIME_NOTIFY", payload: event.data })
      .catch(() => {});
  };

  ws.onerror = () => {
    try {
      ws.close();
    } catch {
      // ignore
    }
  };

  ws.onclose = () => {
    // A socket that stop() replaced closes late; it must not touch its successor.
    if (socket !== ws) {
      return;
    }

    socket = null;
    scheduleReconnect();
  };
}

function stop() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  if (socket) {
    socket.close();
    socket = null;
  }
}

ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "START_WEBSOCKET") {
    // The service worker sends this on every wake. Keep a healthy connection.
    if (
      socket?.readyState === WebSocket.OPEN &&
      config?.serverUrl === message.serverUrl &&
      config?.deviceToken === message.deviceToken
    ) {
      sendResponse({ success: true });

      return true;
    }

    config = {
      serverUrl: message.serverUrl,
      deviceToken: message.deviceToken,
    };
    stop();
    connect();
    sendResponse({ success: true });

    return true;
  }

  if (message?.type === "STOP_WEBSOCKET") {
    config = null;
    stop();
    sendResponse({ success: true });

    return true;
  }

  if (message?.type === "OFFSCREEN_PING") {
    sendResponse({ success: true, message: "pong" });

    return true;
  }

  if (message?.type === "WS_STATUS") {
    const open = !!(socket && socket.readyState === WebSocket.OPEN);
    sendResponse({ success: true, open });

    return true;
  }
});
