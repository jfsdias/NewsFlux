import { cloneElement, createElement } from "react"

/**
 * In a narrow pane the Sources table is laid out as rows (FeedList.css), and a browser may then stop
 * announcing it as a table. The roles are written in the markup, at every width.
 */
const withRole = (Tag, role) => {
  // Arco hands a row component the record and its index, which the element must not get.
  const Element = ({ record: _record, index: _index, ...props }) =>
    createElement(Tag, { ...props, role })
  return Element
}

export const FEED_TABLE_COMPONENTS = {
  table: withRole("table", "table"),
  header: {
    thead: withRole("thead", "rowgroup"),
    row: withRole("tr", "row"),
    th: withRole("th", "columnheader"),
    // Arco draws the header cell with the checkbox itself, not through `th`.
    operations: ({ selectionNode, expandNode }) => [
      { name: "expandNode", node: expandNode },
      {
        name: "selectionNode",
        node: selectionNode && cloneElement(selectionNode, { role: "columnheader" }),
      },
    ],
  },
  body: {
    tbody: withRole("tbody", "rowgroup"),
    row: withRole("tr", "row"),
    td: withRole("td", "cell"),
  },
}
