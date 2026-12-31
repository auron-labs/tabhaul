import { createContext, useContext, useEffect, useRef } from "react";

import { ext } from "./lib/ext";

export const OptionsContext = createContext(null);

export const useOptions = () => useContext(OptionsContext);

/** Subscribes to local extension storage changes with the latest handler. */
export const useStorageChange = (handler) => {
  const latest = useRef(handler);

  useEffect(() => {
    latest.current = handler;
  });

  useEffect(() => {
    const listener = (changes, area) => {
      if (area === "local") {
        latest.current(changes);
      }
    };

    ext.storage.onChanged?.addListener(listener);

    return () => ext.storage.onChanged?.removeListener(listener);
  }, []);
};
