const ARROWS = { left: "←", right: "→", up: "↑", down: "↓" }

const capitalizeFirstLetter = (word) => word.charAt(0).toUpperCase() + word.slice(1)

// "shift+n" -> "Shift + N", "left" -> "←". Only a whole key name is an arrow: "pageup" stays "Pageup".
export const formatHotkeyPart = (part) => ARROWS[part] ?? capitalizeFirstLetter(part)

export const formatHotkey = (key) =>
  key.length > 1 && key.includes("+")
    ? key
        .split("+")
        .map((part) => formatHotkeyPart(part))
        .join(" + ")
    : formatHotkeyPart(key)
