import { createElement, lazy, useState } from "react"

// Apart from the function below: inside it, the React Compiler would take the functions given to a
// hook out to the top of the module, away from the variables they read.
const Drawn = ({ pick, props }) => {
  // The same one for as long as it is on screen: another would start from nothing.
  const [component] = useState(pick)
  return createElement(component, props)
}

/**
 * A component with a file of its own, for what is not part of the first screen: draw it inside a
 * Suspense, and call `preload` when the browser is idle.
 *
 * `lazy` alone is not enough: it shows its fallback at the first drawing even when the file is
 * already here, and React then keeps the fallback on screen for some 300 ms. The file that is here
 * is therefore drawn directly, and `lazy` is left for a tap made before it came.
 *
 * @template {import("react").ComponentType<any>} T
 * @param {() => Promise<{ default: T }>} load
 */
const createLateComponent = (load) => {
  const file = { component: /** @type {T | null} */ (null) }
  const preload = async () => {
    const module = await load()
    file.component = module.default
    return module
  }
  // One for all: after a failure the error goes up, instead of asking again without end.
  const whenItComes = lazy(preload)
  const pick = () => file.component ?? whenItComes
  const LateComponent = (/** @type {import("react").ComponentProps<T>} */ props) =>
    createElement(Drawn, { pick, props })
  LateComponent.preload = preload
  return LateComponent
}

export default createLateComponent
