/* global detectBrowser, isValidServerUrl */
import { CheckCircle2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import { Actions, Section, TextField } from "../components";
import { formatDateTime } from "../lib/format";
import { useOptions } from "../options-context";

const STATUS_COLORS = {
  connected: "bg-success",
  error: "bg-destructive",
  ok: "bg-success",
  pending: "bg-muted-foreground",
  warning: "bg-warning",
};

const pairedStatus = (syncState) => {
  if (syncState?.serverReachable === false) {
    return {
      message:
        "Paired — server not reachable. Start the server or check the URL; sync and remote tabs stay offline until it responds.",
      state: "warning",
    };
  }

  return syncState?.serverReachable === true
    ? { message: "Device connected · server reachable", state: "ok" }
    : {
        message: "Device connected · server status not checked yet",
        state: "pending",
      };
};

const Info = ({ label, value }) => (
  <div className="flex justify-between gap-4 text-sm">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="font-mono break-all">{value}</dd>
  </div>
);

export const SetupTab = () => {
  const {
    api,
    config,
    connection,
    disconnect,
    notify,
    saveConfiguration,
    setConnection,
    showStatus,
    status,
    storage,
    sync,
    withLoading,
  } = useOptions();

  const [form, setForm] = useState({
    activationToken: "",
    deviceName: config.deviceName || "",
    email: config.email || "",
    inviteToken: "",
    pairingCode: "",
    rename: "",
    serverUrl: config.serverUrl || "",
  });

  const [awaitingActivation, setAwaitingActivation] = useState(false);

  const bind = (name) => ({
    onValueChange: (value) =>
      setForm((current) => ({ ...current, [name]: value })),
    value: form[name],
  });

  const serverUrl = form.serverUrl.trim();
  const deviceName = form.deviceName.trim() || "My Browser";

  const validateServerUrl = () => {
    if (!serverUrl) {
      showStatus("error", "Server URL is required");

      return false;
    }

    if (!isValidServerUrl(serverUrl)) {
      showStatus("error", "Invalid server URL");

      return false;
    }

    return true;
  };

  const showConnected = (deviceId) => {
    setAwaitingActivation(false);
    setConnection({ deviceId, serverUrl });
    // Replaced by the live paired status once the server has been probed.
    showStatus("pending", "Device connected · server status not checked yet");
  };

  const storeDevice = async (response) => {
    const deviceToken = response.device_token || response.deviceToken;
    const deviceId = response.device_id || response.deviceId;

    api.setDeviceToken(deviceToken);
    await saveConfiguration({ deviceName, deviceToken, serverUrl });
    await storage.setDeviceInfo({
      browser: detectBrowser(),
      id: deviceId || null,
      name: deviceName,
      registeredAt: Date.now(),
    });
    showConnected(deviceId || "-");
  };

  const pair = async ({ failure, loading, request, success }) => {
    api.setServerUrl(serverUrl);

    try {
      await withLoading(loading, async () => {
        await storeDevice(await request());
        notify(success);
      });
    } catch (error) {
      showStatus("error", `${failure}: ${error.message}`);
    }
  };

  const testConnection = async () => {
    if (!validateServerUrl()) {
      return;
    }

    api.setServerUrl(serverUrl);

    try {
      const response = await withLoading("Testing connection...", () =>
        api.healthCheck()
      );

      showStatus(
        "connected",
        response?.status ? `Server: ${response.status}` : "Server reachable"
      );
    } catch (error) {
      showStatus("error", `Connection failed: ${error.message}`);
    }
  };

  const activateWithInvite = async () => {
    if (!validateServerUrl()) {
      return;
    }

    const token = form.inviteToken.trim();

    if (!token) {
      showStatus("error", "Invite token is required");

      return;
    }

    await pair({
      failure: "Invite activation failed",
      loading: "Activating device...",
      request: async () => {
        const response = await api.activateInvite(
          token,
          deviceName,
          detectBrowser()
        );

        setForm((current) => ({ ...current, inviteToken: "" }));

        return response;
      },
      success: "Device activated via invite",
    });
  };

  const registerWithPairing = async () => {
    if (!validateServerUrl()) {
      return;
    }

    const code = form.pairingCode.trim();

    if (!code) {
      showStatus("error", "Pairing code is required");

      return;
    }

    await pair({
      failure: "Pairing failed",
      loading: "Registering device...",
      request: () =>
        api.registerDeviceWithPairing(code, deviceName, detectBrowser()),
      success: "Device registered",
    });
  };

  const activateDevice = async () => {
    if (!validateServerUrl()) {
      return;
    }

    const token = form.activationToken.trim();

    if (!token) {
      showStatus("error", "Activation token is required");

      return;
    }

    await pair({
      failure: "Activation failed",
      loading: "Activating device...",
      request: () => api.activateDevice(token, deviceName, detectBrowser()),
      success: "Device activated successfully",
    });
  };

  const requestMagicLink = async () => {
    if (!validateServerUrl()) {
      return;
    }

    let email = form.email.trim();

    if (!email) {
      // Dev convenience: use a placeholder email
      email = "dev@local";
      setForm((current) => ({ ...current, email }));
      notify("Using dev@local for testing");
    }

    api.setServerUrl(serverUrl);

    try {
      await withLoading("Requesting magic link...", async () => {
        await saveConfiguration({ deviceName, email, serverUrl });
        const response = await api.requestMagicLink(email, deviceName);

        if (response?.device_token || response?.deviceToken) {
          await storeDevice(response);
          notify("Device activated (dev mode)");

          return;
        }

        showStatus("connected", response?.message || "Magic link sent");
        setForm((current) => ({ ...current, activationToken: "" }));
        setAwaitingActivation(true);
        setConnection(null);
      });
    } catch (error) {
      showStatus("error", `Magic link failed: ${error.message}`);
    }
  };

  const createPairingCode = async () => {
    const stored = await storage.getConfig();

    if (!stored.serverUrl || !stored.deviceToken) {
      showStatus(
        "error",
        "This browser is not paired yet. Generate the code on a paired browser."
      );

      return;
    }

    api.setServerUrl(stored.serverUrl);
    api.setDeviceToken(stored.deviceToken);

    try {
      const response = await withLoading("Generating pairing code...", () =>
        api.requestPairingCode()
      );

      setForm((current) => ({
        ...current,
        pairingCode: response?.pairing_code || "",
      }));
      notify("Pairing code generated");
    } catch (error) {
      showStatus("error", `Pairing code failed: ${error.message}`);
    }
  };

  const renameDevice = async () => {
    const name = form.rename.trim();

    if (!name) {
      notify("Enter a device name");

      return;
    }

    const stored = await storage.getConfig();
    const info = await storage.getDeviceInfo();

    if (!stored.serverUrl || !stored.deviceToken || !info?.id) {
      showStatus("error", "Not connected");

      return;
    }

    api.setServerUrl(stored.serverUrl);
    api.setDeviceToken(stored.deviceToken);

    try {
      await api.updateDeviceName(info.id, name);
      await storage.setDeviceInfo({ name });
      await saveConfiguration({ deviceName: name });
      notify("Device name updated");
    } catch (error) {
      showStatus("error", `Rename failed: ${error.message}`);
    }
  };

  const disconnectDevice = async () => {
    try {
      await withLoading("Disconnecting...", disconnect);
      notify("Device disconnected");
    } catch (error) {
      showStatus("error", `Failed to disconnect: ${error.message}`);
    }
  };

  // Once the server has been probed, a generic "connected" line gives way to
  // the live state; action results and errors stay as they are.
  const shownStatus =
    connection &&
    sync?.syncState &&
    (!status || status.state === "pending" || status.state === "ok")
      ? pairedStatus(sync.syncState)
      : status;

  return (
    <>
      <Section
        title="Connect to your server"
        description="Point the extension at your self-hosted KeepSync server. The first time you boot the server it prints a one-shot invite token in the log — use that for your first device. After that, add more browsers from this same page with a pairing code."
      >
        <TextField
          label="Server URL"
          type="url"
          placeholder="http://localhost:8787"
          help="The public URL of your KeepSync server (http or https)."
          required
          {...bind("serverUrl")}
        />
        <TextField
          label="Device name"
          placeholder="My Chrome · Laptop"
          help="Shown in the Devices list so you can identify this browser."
          {...bind("deviceName")}
        />
        {shownStatus ? (
          <p role="status" className="flex items-center gap-2 text-sm">
            <span
              className={`size-2 shrink-0 rounded-full ${STATUS_COLORS[shownStatus.state]}`}
              aria-hidden="true"
            />
            {shownStatus.message}
          </p>
        ) : null}
        <Actions>
          <Button variant="outline" onClick={testConnection}>
            Test connection
          </Button>
        </Actions>
      </Section>

      <Section
        title="Pair with an invite token"
        description={
          <>
            Recommended for your <strong>first</strong> device. Copy the token
            from the server log (printed once on first boot) or generate one
            with <code>keepsync-server invite --email you@example.com</code>.
          </>
        }
      >
        <TextField
          label="Invite token"
          placeholder="Paste the token from the server log"
          help="Tokens are single-use. No email delivery required."
          {...bind("inviteToken")}
        />
        <Actions>
          <Button onClick={activateWithInvite}>Activate with invite</Button>
        </Actions>
      </Section>

      <Section
        title="Pair with another browser"
        description="Use this to add a second browser once one is already paired. Generate a code on the paired device, then enter it here."
      >
        <TextField
          label="Pairing code"
          placeholder="e.g. 4F9-2K7"
          autoComplete="off"
          help="Short single-use code from the Devices tab of a paired browser."
          {...bind("pairingCode")}
        />
        <Actions>
          <Button variant="outline" onClick={createPairingCode}>
            Generate code (on this device)
          </Button>
          <Button onClick={registerWithPairing}>Register with code</Button>
        </Actions>
      </Section>

      <Section
        title="Pair by email"
        description="Only works if the server has SMTP configured. Safe to skip for self-hosted setups — use an invite token or pairing code instead."
      >
        <TextField
          label="Email address"
          type="email"
          placeholder="you@example.com"
          help="The server emails a magic link; click it to activate this device."
          {...bind("email")}
        />
        <Actions>
          <Button variant="outline" onClick={requestMagicLink}>
            Send magic link
          </Button>
        </Actions>
      </Section>

      {awaitingActivation ? (
        <Section
          title="Check your email"
          description="Open the email and click the magic link to activate this device. The link expires in 15 minutes."
        >
          <TextField
            label="Or paste the activation token"
            placeholder="Paste the token from the email"
            {...bind("activationToken")}
          />
          <Actions>
            <Button onClick={activateDevice}>Activate device</Button>
            <Button variant="outline" onClick={requestMagicLink}>
              Resend magic link
            </Button>
          </Actions>
        </Section>
      ) : null}

      {connection ? (
        <Section title="Connected">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="text-success" aria-hidden="true" />
            <div>
              <h3 className="font-medium">This device is paired</h3>
              <p className="text-muted-foreground text-sm">
                Tab sync is active. Changes propagate across your browsers in
                real time.
              </p>
            </div>
          </div>
          <dl className="flex flex-col gap-2">
            <Info label="Device ID" value={connection.deviceId || "-"} />
            <Info label="Server" value={connection.serverUrl || "-"} />
            <Info
              label="Last sync"
              value={formatDateTime(sync?.syncState?.lastSyncTime)}
            />
          </dl>
          <TextField
            label="Rename device"
            placeholder="New device name"
            {...bind("rename")}
          />
          <Actions>
            <Button variant="outline" onClick={renameDevice}>
              Update name
            </Button>
            <Button variant="destructive" onClick={disconnectDevice}>
              Disconnect this device
            </Button>
          </Actions>
        </Section>
      ) : null}
    </>
  );
};
