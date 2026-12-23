// Modules that a build makes, so that `pnpm types:check` says the same before and after one.
// Types only: nothing here runs.
/// <reference types="vite-plugin-pwa/client" />

declare module "@/version-info.json" {
  const versionInfo: { gitDate: string; gitFullHash: string; gitHash: string }
  export default versionInfo
}
