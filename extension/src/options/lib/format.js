export const formatDateTime = (value, fallback = "Never") =>
  value ? new Date(value).toLocaleString() : fallback;

export const formatShortDateTime = (value, fallback = "—") =>
  value
    ? new Date(value).toLocaleString(undefined, {
        dateStyle: "short",
        timeStyle: "short",
      })
    : fallback;

const BROWSER_NAMES = {
  chrome: "Chrome",
  edge: "Edge",
  firefox: "Firefox",
  unknown: "Browser",
};

export const formatBrowserName = (stored) => {
  if (!stored) {
    return "Browser";
  }

  const name = String(stored).toLowerCase();

  return BROWSER_NAMES[name] || name.charAt(0).toUpperCase() + name.slice(1);
};

export const truncate = (value, max) =>
  value.length > max ? `${value.slice(0, max)}…` : value;
