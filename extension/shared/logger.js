// KeepSync Logger — wraps console with redaction + debug toggle.
// Load this script FIRST in every context (background, popup, options, offscreen)
// so the global `logger` object is available to all downstream scripts.
(function (globalScope) {
  const DEBUG = false;

  function redact(arg) {
    if (typeof arg !== "string") {
      return arg;
    }

    return arg
      .replaceAll(/token=[^&\s]+/gi, "token=<redacted>")
      .replaceAll(/Bearer\s+\S+/gi, "Bearer <redacted>");
  }

  function sanitize(args) {
    return [...args].map(redact);
  }

  const logger = {
    log: DEBUG
      ? function log() {
          console.log.apply(console, sanitize(arguments));
        }
      : function log() {},
    info: DEBUG
      ? function info() {
          console.info.apply(console, sanitize(arguments));
        }
      : function info() {},
    warn() {
      console.warn.apply(console, sanitize(arguments));
    },
    error() {
      console.error.apply(console, sanitize(arguments));

      if (globalScope.captureError) {
        globalScope.captureError(sanitize(arguments));
      }
    },
  };

  globalScope.logger = logger;
})(typeof self === "undefined" ? window : self);
