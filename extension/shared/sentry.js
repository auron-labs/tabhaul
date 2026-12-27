// Error reporting. Off unless the build sets EXTENSION_PUBLIC_SENTRY_DSN.
import { captureException, captureMessage, init } from "@sentry/browser";

(function (globalScope) {
  const dsn = process.env.EXTENSION_PUBLIC_SENTRY_DSN;

  if (!dsn) {
    return;
  }

  const redact = (text) =>
    text?.replaceAll(/token=[^&\s]+/gi, "token=<redacted>");

  init({
    dsn,
    // Breadcrumbs record requests and console output, which include tab URLs.
    maxBreadcrumbs: 0,
    skipBrowserExtensionCheck: true,
    beforeSend(event) {
      for (const exception of event.exception?.values ?? []) {
        exception.value = redact(exception.value);
      }

      event.message = redact(event.message);

      return event;
    },
  });

  globalScope.captureError = (args) => {
    const error = args.find((arg) => arg instanceof Error);

    if (error) {
      captureException(error);
    } else {
      captureMessage(args.map(String).join(" "), "error");
    }
  };
})(typeof self === "undefined" ? window : self);
