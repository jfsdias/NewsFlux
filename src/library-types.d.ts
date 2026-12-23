// What the libraries accept and their own types do not say. Types only: nothing here runs.
import type { Store, StoreValue } from "nanostores"

declare module "@nanostores/react" {
  // `keys` works on every store that holds an object (listenKeys compares the keys), not only on
  // a `map`; settingsState is a persistentAtom.
  export function useStore<S extends Store>(
    store: S,
    options: { keys: (keyof StoreValue<S>)[] },
  ): StoreValue<S>
}

declare module "react" {
  // Custom properties in `style`.
  interface CSSProperties {
    [name: `--${string}`]: string | number | undefined
  }
}

declare global {
  interface Navigator {
    /** Network Information API; Chromium only. */
    connection?: { saveData?: boolean }
    /** Safari, when opened from the home screen. */
    standalone?: boolean
  }
}
