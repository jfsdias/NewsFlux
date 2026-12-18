// Clear space kept between the control and any other list control it is moved away from: 8px
// between touch targets, 4px for a mouse or pen.
const OBSTACLE_GAP_PX = 8

const clampRatio = (value) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0))

export const createFloatingPositionBounds = ({
  viewportWidth,
  viewportHeight,
  controlWidth,
  controlHeight,
  safeArea = {},
  bottomReserved = 0,
  edgeSpacing = 12,
  // How far above its lowest place the control may rest (phones: a band above the tab bar, so it
  // never parks over the stories being read). Omitted: anywhere up to the top edge.
  maxLift = Number.POSITIVE_INFINITY,
  // Where the visible area starts inside the layout viewport. On phones the on-screen keyboard
  // shrinks only the visual viewport, so the bounds follow it (see readVisibleViewport).
  viewportTop = 0,
  viewportLeft = 0,
  // Rectangles ({ left, top, right, bottom }) of the other list controls (the rail beside the list,
  // the header's Search and options, the footer's Mark older, filters and Refresh). The control
  // never rests over one: clampFloatingPosition moves it to the nearest place clear of them all.
  obstacles = [],
  // The control's drawn size, when smaller than the size it is kept in the window with (a 32px
  // desktop button kept as a 48px target): obstacles are cleared by what is drawn.
  footprint = { width: controlWidth, height: controlHeight },
  obstacleGap = OBSTACLE_GAP_PX,
}) => {
  const minX = Math.max(0, viewportLeft) + Math.max(0, safeArea.left ?? 0) + edgeSpacing
  // The highest the control may ever go, whatever the band: v1 preferences were fractions of
  // [topY, maxY], so their migration needs it.
  const topY = Math.max(0, viewportTop) + Math.max(0, safeArea.top ?? 0) + edgeSpacing
  const maxY = Math.max(
    topY,
    Math.max(0, viewportTop) +
      viewportHeight -
      Math.max(0, safeArea.bottom ?? 0) -
      Math.max(0, bottomReserved) -
      edgeSpacing -
      controlHeight,
  )
  const lift = Number.isFinite(maxLift) ? Math.max(0, maxLift) : Number.POSITIVE_INFINITY
  const blockers = (obstacles ?? []).filter(
    (rect) =>
      rect &&
      [rect.left, rect.top, rect.right, rect.bottom].every((value) => Number.isFinite(value)) &&
      rect.right > rect.left &&
      rect.bottom > rect.top,
  )

  return {
    ...(blockers.length > 0
      ? {
          obstacles: blockers.map(({ left, top, right, bottom }) => ({ left, top, right, bottom })),
          footprintWidth: footprint?.width ?? controlWidth,
          footprintHeight: footprint?.height ?? controlHeight,
          obstacleGap: Math.max(0, obstacleGap),
        }
      : {}),
    minX,
    minY: Math.max(topY, maxY - lift),
    maxX: Math.max(
      minX,
      Math.max(0, viewportLeft) +
        viewportWidth -
        Math.max(0, safeArea.right ?? 0) -
        edgeSpacing -
        controlWidth,
    ),
    maxY,
    topY,
  }
}

// The part of the page the reader can see. The layout viewport (innerWidth × innerHeight) does not
// shrink for the on-screen keyboard on iOS; the visual viewport does.
export const readVisibleViewport = (scope = globalThis) => {
  const visual = scope.visualViewport
  if (visual && Number.isFinite(visual.height) && visual.height > 0) {
    return {
      width: visual.width,
      height: visual.height,
      top: Math.max(0, visual.offsetTop || 0),
      left: Math.max(0, visual.offsetLeft || 0),
    }
  }
  return { width: scope.innerWidth, height: scope.innerHeight, top: 0, left: 0 }
}

const clampToBox = (position, bounds) => ({
  x: Math.min(
    bounds.maxX,
    Math.max(bounds.minX, Number.isFinite(position?.x) ? position.x : bounds.minX),
  ),
  y: Math.min(
    bounds.maxY,
    Math.max(bounds.minY, Number.isFinite(position?.y) ? position.y : bounds.minY),
  ),
})

// Whether the control at `position` comes within the gap of `rect`.
const coversObstacle = (position, bounds, rect) => {
  const gap = bounds.obstacleGap ?? 0
  return (
    position.x < rect.right + gap &&
    position.x + bounds.footprintWidth > rect.left - gap &&
    position.y < rect.bottom + gap &&
    position.y + bounds.footprintHeight > rect.top - gap
  )
}

const isClear = (position, bounds) =>
  bounds.obstacles.every((rect) => !coversObstacle(position, bounds, rect))

// The nearest place inside the bounds that keeps the gap from every obstacle: beside or above or
// below one of them, or in a corner of the bounds. Null when the obstacles leave no room at all.
const avoidObstacles = (position, bounds) => {
  if (isClear(position, bounds)) {
    return position
  }

  const gap = bounds.obstacleGap ?? 0
  const xs = [position.x, bounds.minX, bounds.maxX]
  const ys = [position.y, bounds.minY, bounds.maxY]
  for (const rect of bounds.obstacles) {
    xs.push(rect.left - gap - bounds.footprintWidth, rect.right + gap)
    ys.push(rect.top - gap - bounds.footprintHeight, rect.bottom + gap)
  }

  let best = null
  let bestDistance = Number.POSITIVE_INFINITY
  for (const x of xs) {
    for (const y of ys) {
      const candidate = clampToBox({ x, y }, bounds)
      const distance = Math.hypot(candidate.x - position.x, candidate.y - position.y)
      if (distance < bestDistance && isClear(candidate, bounds)) {
        best = candidate
        bestDistance = distance
      }
    }
  }
  return best
}

// Inside the bounds and, when the bounds carry obstacles, clear of them. With no clear place left
// the control goes to its lowest trailing corner, the docked place it is drawn from.
export const clampFloatingPosition = (position, bounds) => {
  const clamped = clampToBox(position, bounds)
  if (!bounds.obstacles?.length) {
    return clamped
  }
  return avoidObstacles(clamped, bounds) ?? { x: bounds.maxX, y: bounds.maxY }
}

// Whether the bounds' obstacles leave the control somewhere to rest.
export const hasClearFloatingPosition = (bounds) =>
  !bounds.obstacles?.length ||
  avoidObstacles(clampToBox({ x: bounds.maxX, y: bounds.maxY }, bounds), bounds) !== null

export const normalizeFloatingPosition = (position, bounds) => {
  const clamped = clampFloatingPosition(position, bounds)
  const width = bounds.maxX - bounds.minX
  const height = bounds.maxY - bounds.minY

  return {
    x: width > 0 ? clampRatio((clamped.x - bounds.minX) / width) : 0,
    y: height > 0 ? clampRatio((clamped.y - bounds.minY) / height) : 0,
  }
}

export const denormalizeFloatingPosition = (normalizedPosition, bounds) =>
  clampFloatingPosition(
    {
      x: bounds.minX + clampRatio(normalizedPosition?.x) * Math.max(0, bounds.maxX - bounds.minX),
      y: bounds.minY + clampRatio(normalizedPosition?.y) * Math.max(0, bounds.maxY - bounds.minY),
    },
    bounds,
  )

// Version 1 (legacy): x and y as fractions of the travel. The y fraction was of [topY, maxY].
export const parseFloatingPositionPreference = (value) => {
  try {
    const preference = JSON.parse(value)
    if (
      preference?.version !== 1 ||
      !Number.isFinite(preference.x) ||
      !Number.isFinite(preference.y)
    ) {
      return null
    }

    return { x: clampRatio(preference.x), y: clampRatio(preference.y) }
  } catch {
    return null
  }
}

export const FLOATING_POSITION_VERSION = 2

// Version 2: x as a fraction of the sideways travel, and `lift`, how many pixels the control rests
// above its lowest (docked) row. The lift means the same thing whatever the band, the window class
// or the orientation, so a saved place never jumps when the phone turns or the band changes.
export const serializeFloatingPosition = (position, bounds) => {
  const clamped = clampFloatingPosition(position, bounds)
  const width = bounds.maxX - bounds.minX

  return {
    version: FLOATING_POSITION_VERSION,
    x: width > 0 ? clampRatio((clamped.x - bounds.minX) / width) : 0,
    lift: Math.max(0, Math.round(bounds.maxY - clamped.y)),
  }
}

// Reads either version. A v1 value is kept as it was saved and converted against the live bounds
// in resolveFloatingPosition, so its absolute pixel is preserved (then clamped to the band).
export const readFloatingPositionPreference = (value) => {
  const legacy = parseFloatingPositionPreference(value)
  if (legacy) {
    return { version: 1, ...legacy }
  }

  try {
    const preference = JSON.parse(value)
    if (
      preference?.version !== FLOATING_POSITION_VERSION ||
      !Number.isFinite(preference.x) ||
      !Number.isFinite(preference.lift)
    ) {
      return null
    }

    return {
      version: FLOATING_POSITION_VERSION,
      x: clampRatio(preference.x),
      lift: Math.max(0, preference.lift),
    }
  } catch {
    return null
  }
}

export const resolveFloatingPosition = (preference, bounds) => {
  const x = bounds.minX + clampRatio(preference?.x) * Math.max(0, bounds.maxX - bounds.minX)
  if (preference?.version === 1) {
    const topY = Number.isFinite(bounds.topY) ? bounds.topY : bounds.minY
    const y = topY + clampRatio(preference.y) * Math.max(0, bounds.maxY - topY)
    return clampFloatingPosition({ x, y }, bounds)
  }

  return clampFloatingPosition({ x, y: bounds.maxY - Math.max(0, preference?.lift ?? 0) }, bounds)
}

// A v1 value written as v2 against the bounds it is read with: the same pixel, limited to the band.
export const migrateFloatingPositionPreference = (preference, bounds) =>
  serializeFloatingPosition(resolveFloatingPosition(preference, bounds), bounds)
