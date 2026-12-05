const equalIds = (left, right) =>
  left === right ||
  (Array.isArray(left) &&
    Array.isArray(right) &&
    left.length === right.length &&
    left.every((id, index) => id === right[index]))

const equalHomeReaderProjection = (left, right) =>
  left === right ||
  (left != null &&
    right != null &&
    left.requestKey === right.requestKey &&
    left.sessionRevision === right.sessionRevision &&
    equalIds(left.highlightIds, right.highlightIds) &&
    equalIds(left.recentIds, right.recentIds))

export default equalHomeReaderProjection
