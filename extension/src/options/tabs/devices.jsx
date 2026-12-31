import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { Actions, Empty, Notice, Section } from "../components";
import { formatDateTime } from "../lib/format";
import { useOptions } from "../options-context";

const DeviceRow = ({ device }) => {
  const {
    api,
    confirm,
    currentDeviceId,
    disconnect,
    notify,
    reloadDevices,
    showStatus,
  } = useOptions();

  const [name, setName] = useState(device.device_name || "");
  const current = device.id === currentDeviceId;
  const label = device.device_name || device.browser || "this device";

  const rename = async () => {
    if (!name.trim()) {
      notify("Enter a device name");

      return;
    }

    try {
      await api.updateDeviceName(device.id, name.trim());
      notify("Device renamed");
      await reloadDevices();
    } catch (error) {
      showStatus("error", `Rename failed: ${error.message}`);
    }
  };

  const revoke = async () => {
    try {
      await api.revokeDevice(device.id);
      notify(current ? "This device signed out" : "Device revoked");

      // Dropping the connection also reloads the list.
      await (current ? disconnect() : reloadDevices());
    } catch (error) {
      showStatus("error", `Revoke failed: ${error.message}`);
    }
  };

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
      <div>
        <p className="font-medium">
          {device.device_name || "Unnamed"} ({device.browser || "unknown"})
          {current ? " — this device" : ""}
        </p>
        <p className="text-muted-foreground text-xs">
          Last seen: {formatDateTime(device.last_seen_at, "Unknown")}
        </p>
      </div>
      <Actions>
        <Input
          className="w-56"
          aria-label={`Rename ${label}`}
          placeholder="Rename device"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button variant="outline" onClick={rename}>
          Rename
        </Button>
        <Button
          variant="destructive"
          title={
            current
              ? "Revoking this device will sign it out and clear local credentials."
              : "Revoking disables tab sync on that device and invalidates its token."
          }
          onClick={() =>
            confirm({
              body: current ? (
                <p>
                  Sign out <strong>{label}</strong> (this browser)? You will
                  need to re-pair to sync again.
                </p>
              ) : (
                <p>
                  Revoke <strong>{label}</strong>? Its token will stop working
                  immediately.
                </p>
              ),
              confirmLabel: current ? "Sign out" : "Revoke",
              onConfirm: revoke,
              title: current ? "Sign out?" : "Revoke device?",
            })
          }
        >
          {current ? "Sign out" : "Revoke"}
        </Button>
      </Actions>
    </li>
  );
};

export const Devices = () => {
  const { devices, reloadDevices } = useOptions();

  return (
    <Section
      title="Devices"
      description="Every browser currently paired to this user account. Revoke any device to invalidate its token and force it back to the setup screen in real time."
    >
      <Actions>
        <Button variant="outline" onClick={reloadDevices}>
          Refresh devices
        </Button>
      </Actions>
      <Notice>{devices.notice}</Notice>
      {devices.loading ? <Empty>Loading devices…</Empty> : null}
      {!devices.loading && devices.items.length === 0 ? (
        <Empty>{devices.empty}</Empty>
      ) : null}
      <ul className="flex flex-col gap-2">
        {devices.items.map((device) => (
          <DeviceRow
            key={`${device.id}|${device.device_name}`}
            device={device}
          />
        ))}
      </ul>
    </Section>
  );
};
