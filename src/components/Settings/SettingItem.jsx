import { Typography } from "@arco-design/web-react"
import { useId, useLayoutEffect, useRef } from "react"

import "./SettingItem.css"

/**
 * @param {{ title: import("react").ReactNode, description?: import("react").ReactNode, children?: import("react").ReactNode }} props
 */
const SettingItem = ({ title, description, children }) => {
  const generatedId = useId()
  const controlRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const titleId = `${generatedId}-title`
  const descriptionId = `${generatedId}-description`

  useLayoutEffect(() => {
    // Layout effects run after refs attach, so current is set here.
    const controls = /** @type {HTMLDivElement} */ (controlRef.current).querySelectorAll(
      '[role="combobox"], [role="slider"], [role="spinbutton"], [role="switch"]',
    )

    for (const control of controls) {
      if (!control.hasAttribute("aria-label") && !control.hasAttribute("aria-labelledby")) {
        control.setAttribute("aria-labelledby", titleId)
      }
      if (description && !control.hasAttribute("aria-describedby")) {
        control.setAttribute("aria-describedby", descriptionId)
      }
    }
    // A group of choices has its own name, its legend.
    if (description) {
      ;/** @type {HTMLDivElement} */ (controlRef.current)
        .querySelector("fieldset")
        ?.setAttribute("aria-describedby", descriptionId)
    }
  }, [description, descriptionId, titleId])

  return (
    <section className="setting-row">
      <header className="setting-row-header">
        <Typography.Title heading={6} id={titleId} style={{ marginTop: 0 }}>
          {title}
        </Typography.Title>
        {description ? (
          <Typography.Text id={descriptionId} type="secondary">
            {description}
          </Typography.Text>
        ) : null}
      </header>
      <div ref={controlRef} className="setting-control">
        {children}
      </div>
    </section>
  )
}

export default SettingItem
