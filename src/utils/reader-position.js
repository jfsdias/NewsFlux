// A position is usable only for exactly the same article body. `line` is null in positions saved
// before the line of text was recorded, and where the article has none: only the offset is left.
export const findReaderPosition = (records, account, entryId, contentFingerprint) => {
  if (
    !Array.isArray(records) ||
    !account ||
    !contentFingerprint ||
    !Number.isSafeInteger(entryId) ||
    entryId <= 0
  ) {
    return null
  }
  const record = records.find(
    (item) =>
      item.account === account &&
      item.kind === "reader" &&
      item.entryId === entryId &&
      item.scope === contentFingerprint,
  )
  return record &&
    Number.isFinite(record.offset) &&
    record.offset >= 0 &&
    record.offset <= 10_000_000
    ? { line: record.line ?? null, offset: record.offset, ...(record.at && { at: record.at }) }
    : null
}

// The place saved here or the one another device shared, whichever is later. Only the line of the
// shared one means the same on this screen.
export const pickReaderPosition = (local, shared) =>
  shared && shared.at > (local?.at ?? 0) ? { line: shared.line, offset: local?.offset ?? 0 } : local

export const clampReaderPosition = (offset, scrollHeight, clientHeight) =>
  Math.min(offset, Math.max(0, scrollHeight - clientHeight))

// Allow scroll momentum briefly after the last trusted gesture, unless continuity was reset.
export const canCaptureReaderScroll = (gesture, revision, now) =>
  gesture !== null && gesture.revision === revision && now >= gesture.at && now - gesture.at <= 1500
