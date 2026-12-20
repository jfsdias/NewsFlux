// Run before the loading stylesheet. useTheme takes over after mount.
try {
  const settings = JSON.parse(localStorage.getItem("settings"))
  const mode = settings?.themeMode ?? "system"
  if (
    settings?.pureBlack === true &&
    (mode === "dark" ||
      (mode === "system" && globalThis.matchMedia("(prefers-color-scheme: dark)").matches))
  ) {
    document.documentElement.dataset.pureBlack = ""
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
      meta.setAttribute("content", "#000000")
    }
  }
} catch {
  // Storage may be unavailable or malformed. Keep the default loading palette.
}
