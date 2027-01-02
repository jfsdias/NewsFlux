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

// The iOS body style follows Dynamic Type even in a standalone web app.
const bodyScale = (pixels) => (Number.isFinite(pixels) ? Math.min(2, Math.max(1, pixels / 17)) : 1)

if (
  /iPhone|iPad|iPod/u.test(globalThis.navigator?.userAgent) ||
  (globalThis.navigator?.platform === "MacIntel" && navigator.maxTouchPoints > 1)
) {
  const root = document.documentElement
  const updateScale = () => {
    const probe = document.createElement("span")
    probe.style.cssText = "position:absolute;visibility:hidden;font:-apple-system-body"
    root.append(probe)
    const scale = bodyScale(Number.parseFloat(getComputedStyle(probe).fontSize))
    probe.remove()
    const fontSize = scale > 1 ? `${16 * scale}px` : ""
    if (root.style.fontSize !== fontSize) {
      root.style.fontSize = fontSize
      globalThis.dispatchEvent(new Event("nf-root-font-size-change"))
    }
  }
  updateScale()
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      updateScale()
    }
  })
}
