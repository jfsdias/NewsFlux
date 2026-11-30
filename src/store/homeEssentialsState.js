import { persistentAtom } from "@nanostores/persistent"

// Essentials is part of Home and works without AI, so it is on by default. The only control is the
// "Show Essentials" switch in Home tools; an unreadable value falls back to "shown".
export const homeEssentialsEnabledState = persistentAtom("home-essentials-enabled", true, {
  encode: (value) => (value ? "1" : "0"),
  decode: (value) => value !== "0",
})

export const setHomeEssentialsEnabled = (enabled) =>
  homeEssentialsEnabledState.set(enabled === true)
