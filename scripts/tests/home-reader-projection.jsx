/* eslint-disable react-refresh/only-export-components */
import React from "react"
import { createRoot } from "react-dom/client"

import useHomeReaderProjectionPublisher from "@/hooks/useHomeReaderProjectionPublisher"

const calls = []
const callbacks = {
  a: (projection) => calls.push({ callback: "a", projection }),
  b: (projection) => calls.push({ callback: "b", projection }),
}
const root = createRoot(document.querySelector("#root"))
function Probe({ projection, callback }) {
  useHomeReaderProjectionPublisher(projection, callbacks[callback])
  return <span>Ready</span>
}
globalThis.renderProjection = (projection, callback) =>
  root.render(<Probe callback={callback} projection={projection} />)
globalThis.projectionCalls = () => structuredClone(calls)
