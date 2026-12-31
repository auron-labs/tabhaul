# Tabhaul

> Sync tabs across Chrome and Firefox browsers with a self-hosted server

[![CI](https://github.com/aaronflorey/tabhaul/actions/workflows/ci.yml/badge.svg)](https://github.com/aaronflorey/tabhaul/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> **⚠ Beta — This software is still in active development and testing.
> Use at your own risk. APIs and data formats may change without notice.**

A **Manifest V3** browser extension and **Go server** for syncing tabs across
devices. Privacy-focused, self-hosted, and email-optional — bootstrap with a
CLI invite token, no SMTP required.

Maintained fork of [lachlanallison/keepsync](https://github.com/lachlanallison/keepsync),
originally created by [Lachlan Allison](https://github.com/lachlanallison).

---

## Table of Contents

- [Features](#features)
- [Prerequisites](#prerequisites)
- [Quick Start](#quick-start)
  - [1. Install Go](#1-install-go)
  - [2. Configure the server](#2-configure-the-server)
  - [3. Run the server](#3-run-the-server)
  - [4. Load the extension](#4-load-the-extension)
  - [5. Pair a device](#5-pair-a-device)
- [Pairing Methods Explained](#pairing-methods-explained)
- [Configuration Reference](#configuration-reference)
- [Production Deployment](#production-deployment)
- [Development](#development)
- [Roadmap / TODO](#roadmap--todo)

---

## Features

- **Real-time sync** — WebSocket/SSE with polling fallback
- **Cross-browser** — Chrome + Firefox (MV3), same server
- **Device management** — list, name, and revoke devices from the options page
- **Conflict resolution** — optimistic locking on snapshots, last-write-wins
  with stale-event drop on individual tab events
- **Self-hosted** — you own the data; no third party required
- **Multiple pairing methods** — CLI invite, device pairing code, or magic-link
- **Quotas & rate limiting** — prevent runaway storage and abuse

---

## Prerequisites

| Tool | Version | Required for |
|---|---|---|
| **Go** | 1.26+ | Server. Uses `modernc.org/sqlite` so **no CGO/gcc is required**. |
| **Bun** | 1.5+ | Building, running and testing the extension. |
| **Docker** | any | *Optional*, for production `docker-compose` deploys. |

No mail server needed to test locally (`DEV_MODE=true` returns tokens inline).

---

## Quick Start

Get a running server and extension in under 5 minutes.

### 1. Install Go

**Windows (PowerShell):**

```powershell
winget install --id GoLang.Go -e
# If Go is already installed but not on PATH for the current session:
$env:PATH += ";C:\Program Files\Go\bin"
go version  # should print go1.26+
```

**macOS:**

```bash
brew install go
go version
```

**Linux:** install from [go.dev/dl](https://go.dev/dl/); distribution packages are
often too old.

### 2. Configure the server

From the repo root:

```powershell
# Copy the example env file
Copy-Item .env.example .env
```

Open `.env` and change the following for local testing:

```ini
DOMAIN=localhost:8787
ALLOWED_ORIGINS=*
JWT_SECRET=dev-secret-please-change-at-least-32-chars-long
DATABASE_URL=./data/tabhaul.db

# Enable dev mode so /auth/magic-link returns the device token directly
# (no SMTP needed).
DEV_MODE=true
```

> **macOS/Linux:** `cp .env.example .env` instead of the PowerShell line.

### 3. Run the server

```powershell
# Option A — PowerShell helper (Windows, recommended)
.\run-server.ps1
```

```bash
# Option B — go run (cross-platform)
cd server && go run ./cmd
```

```bash
# Option C — build a binary
cd server && go build -o tabhaul-server ./cmd && ./tabhaul-server
```

On first boot (empty database) the server prints a banner with a **one-time
invite token** for pairing your first browser. Copy it — it won't be shown
again on subsequent restarts.

```
==============================================================
  Tabhaul Server — FIRST-DEVICE BOOTSTRAP
==============================================================
  Paste this token into the extension's "Invite token" field:
  <one-time invite token>
==============================================================
```

Verify:

```powershell
curl http://localhost:8787/healthz
# {"status":"ok"}
```

Need a fresh invite later? `cd server && go run ./cmd invite --email admin@localhost`.

### 4. Load the extension

Build it, then load the output folder for your browser. The `extension/` source
folder is not loadable by itself.

```bash
cd extension
bun install --frozen-lockfile
bun run build          # dist/chrome and dist/firefox
```

To report extension errors, set `EXTENSION_PUBLIC_SENTRY_DSN` when building.

**Firefox:** Open `about:debugging#/runtime/this-firefox` → **Load Temporary
Add-on...** → select `extension/dist/firefox/manifest.json`.

**Chrome / Edge:** `chrome://extensions` → **Developer mode** → **Load
unpacked** → select `extension/dist/chrome`.

While editing, `bun run dev` (Chrome) or `bun run dev:firefox` opens a browser
with a separate profile, loads the extension, and reloads it on save.

### 5. Pair a device

Extension icon → **Open Settings** → **Setup** tab.

#### CLI invite token (recommended)

Mint a single-use token and paste it into the extension:
```bash
cd server && go run ./cmd invite --email you@example.com --ttl 24h
```
No SMTP needed. Token is single-use.

#### Dev-mode magic-link
Set `DEV_MODE=true`, enter `http://localhost:8787` + any email, click **Send Magic Link**. Token returned inline.

#### Pairing code (second device)
From an already-paired device: **Devices** tab → **Generate Pairing Code**.
From the new device: paste the 6-character code.

#### Email magic-link *(not fully tested)*
Same as dev-mode magic-link, but requires configured SMTP. Token arrives via email.

---

## Pairing Methods Explained

| Method | Best for | Delivery |
|---|---|---|
| **Invite token (CLI)** | First device, no SMTP | Minted server-side, pasted into extension |
| **Pairing code** | Adding devices from an already-trusted one | 6-char code shown on Device A, typed into Device B |
| **Dev-mode magic-link** | Local testing | Token returned inline (`DEV_MODE=true`) |
| **Email magic-link** | Hosted deployments *(not fully tested)* | Requires SMTP config |

SMTP self-hosted means SPF/DKIM/DMARC, reverse DNS, and blocklist monitoring.
The invite-token and pairing-code flows work without any mail infrastructure.

---

## Configuration Reference

All settings are environment variables (see `.env.example` for the full list):

| Variable | Default | Purpose |
|---|---|---|
| `SERVER_ADDRESS` | `:8787` | Listen address |
| `DATABASE_URL` | `./data/tabhaul.db` | SQLite path |
| `JWT_SECRET` | *(required, ≥32 chars)* | Signs device JWTs |
| `DOMAIN` | — | Public hostname, used in magic-link URLs |
| `ALLOWED_ORIGINS` | — | CORS allowlist (comma-separated). `*` is accepted only with `DEV_MODE=true` |
| `DEV_MODE` | `false` | Return tokens directly from `/auth/magic-link` |
| `QUOTA_LIMIT_MB` | `100` | Per-user storage cap |
| `TOKEN_TTL` | `720h` | Device JWT lifetime |
| `MAX_BODY_BYTES` | `2097152` | Max request body (2 MiB default) |
| `RATE_LIMIT_PER_MINUTE` | `120` | Per-device cap on authed endpoints |
| `SENTRY_DSN` | — | Send server errors to a Sentry-compatible endpoint |
| `SMTP_HOST`/`PORT`/`USERNAME`/`PASSWORD`/`FROM` | — | Only needed if you want real magic-link emails |

---

## Production Deployment

> **⚠ The Docker Compose and Caddy setup is not fully tested. Use at your own risk.**

```bash
cp .env.example .env         # set real JWT_SECRET, DOMAIN, SMTP (optional)
docker compose up -d         # server + Caddy reverse proxy with HTTPS
```

Releases publish the server image to
`ghcr.io/aaronflorey/tabhaul-server`, and Compose uses `latest`. Set
`TABHAUL_VERSION` to pin a release, or add `--build` to build from your checkout.
Packaged Chrome and Firefox extensions are attached to each
[release](https://github.com/aaronflorey/tabhaul/releases).

---

## Development

Tool versions and tasks live in [`mise.toml`](mise.toml). With
[mise](https://mise.jdx.dev) installed:

```bash
mise install       # Go, Bun, and the linters
mise run setup     # dependencies and Git hooks
mise run build     # server and both extensions
mise run install   # server binary into ~/.local/bin
mise run dev       # server in dev mode; stop it with: mise run dev:stop
mise run test      # server and extension tests
mise run check     # everything CI lints; mise run fix applies the fixes
```

Read the dev server's output, including the first-boot invite token, with
`pitchfork logs server`.

### Packaging the extension

```bash
make extension-package   # dist/chrome-extension.zip and dist/firefox-extension.zip
```

Or build and zip `extension/dist/chrome` and `extension/dist/firefox` yourself:

```bash
cd extension
bun install --frozen-lockfile
bun run build && bun run lint   # lint runs Mozilla's addons-linter on the Firefox build
```

[Extension.js](https://extension.js.org) compiles the entries named in
`manifest.json` and minifies them. Keys prefixed `chromium:` or `firefox:` apply
to that browser only. The source has no TypeScript or ES modules.

---

## Roadmap / TODO

- **Tab opener tracking** — Record which parent tab opened a new tab (e.g. right-click "Open in new tab", middle-click, `window.open()`). This enables reconstructing a tree view of tab lineage across devices. See [Horse Browser](https://browser.horse/) for a visual reference of the desired tree UI.

---

## License

MIT — see [LICENSE](LICENSE).

Tabhaul is a fork of KeepSync, created by [Lachlan Allison](https://github.com/lachlanallison) as
[lachlanallison/keepsync](https://github.com/lachlanallison/keepsync).
Tabhaul keeps the original copyright notice and licence.

**Questions?** Open an issue.
