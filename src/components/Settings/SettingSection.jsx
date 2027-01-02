import { Divider, Typography } from "@arco-design/web-react"
import { Children, Fragment, useId } from "react"

import "./SettingSection.css"

/**
 * @param {{
 *   title: string, footer?: import("react").ReactNode, children?: import("react").ReactNode,
 * }} props
 */
const SettingSection = ({ title, footer = null, children }) => {
  const titleId = `${useId()}-title`
  const settingItems = Children.toArray(children)

  return (
    <section aria-labelledby={titleId} className="setting-section">
      <Typography.Title className="setting-section-title" heading={5} id={titleId}>
        {title}
      </Typography.Title>
      {settingItems.length > 0 && (
        <div className="setting-section-items">
          {settingItems.map((settingItem, index) => (
            <Fragment key={/** @type {import("react").ReactElement} */ (settingItem).key ?? index}>
              {index > 0 && <Divider />}
              {settingItem}
            </Fragment>
          ))}
        </div>
      )}
      {footer}
    </section>
  )
}

export default SettingSection
