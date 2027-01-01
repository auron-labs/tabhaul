# Changelog

## 1.0.0 (2027-01-01)


### ⚠ BREAKING CHANGES

* the extension ID, server binary, image, Compose volume, default database path, metric names and TABHAUL_VERSION variable all change. Paired browsers must pair again. Existing Compose installs must move their data to the new volume and filename.
* **extension:** the extension folder no longer loads unpacked. Build it and load dist/chrome or dist/firefox. Chrome gives the unpacked extension a new ID, so those browsers must be paired again.
* **auth:** servers without SMTP can no longer pair by email. Use an invite token or a pairing code.
* **auth:** older extension versions cannot generate pairing codes against this server. Update both together.

### Features

* add Sentry reporting, release publishing and lint tooling ([258d6fa](https://github.com/auron-labs/tabhaul/commit/258d6fa306691d82f9424f62c2e9ecccca8e5be9))
* **extension:** rebuild options page with react and shadcn/ui ([21269c1](https://github.com/auron-labs/tabhaul/commit/21269c1adab5d250e1bfbb0cc3ffb96f30aeb145))
* rename KeepSync to Tabhaul ([e69a1ba](https://github.com/auron-labs/tabhaul/commit/e69a1ba57adf525b63332f55a14ee57135ba14d8))


### Bug Fixes

* **auth:** never return magic-link tokens to the caller ([fe9407f](https://github.com/auron-labs/tabhaul/commit/fe9407f7ca4fb6d993b2f53351402aa693376617))
* **auth:** require a paired device to create pairing codes ([5533973](https://github.com/auron-labs/tabhaul/commit/5533973ea647c6343fe2de597d3041aed148b010))
* **caddy:** make the proxy config load on the stock image ([aaa4860](https://github.com/auron-labs/tabhaul/commit/aaa4860293dbdd258331f7de6dee8d830871b85a))
* limit pairing attempts and keep port 8787 local in Compose ([ea9a5db](https://github.com/auron-labs/tabhaul/commit/ea9a5db0e59a93aed482571b204838bc904b9d3f))
* restore realtime sync ([217a104](https://github.com/auron-labs/tabhaul/commit/217a104f39c08b6573bb34609aedcb02c1857aa6))


### Build System

* **extension:** replace webpack with Extension.js ([8026275](https://github.com/auron-labs/tabhaul/commit/80262758c34eb83cbae89791128fa811c84c6d45))
