import { Button } from "@arco-design/web-react"
import classNames from "classnames"

import "./StateNotice.css"

/**
 * The one look of "nothing here" and "something failed" on a page: a disk with an icon, what
 * happened, what it means and the way out. `problem` greys the disk, so a failure never wears the
 * accent of "all caught up". A `quiet` action is the second choice beside the main one.
 * An `id` keeps the button in place while its label changes, as a count does.
 * @param {{
 *   actions?: { id?: string, label: string, onClick: () => void, quiet?: boolean }[],
 *   body?: string,
 *   children?: import("react").ReactNode,
 *   className?: string,
 *   icon: import("react").ReactNode,
 *   problem?: boolean,
 *   role?: string,
 *   testId?: string,
 *   title?: string,
 *   titleAs?: "h1" | "h2" | "p",
 * }} props
 */
const StateNotice = ({
  actions = [],
  body,
  children,
  className,
  icon,
  problem = false,
  role,
  testId,
  title,
  titleAs: Title = "p",
}) => (
  <div
    className={classNames("state-notice", { "state-notice-problem": problem }, className)}
    data-testid={testId}
    role={role}
  >
    <span aria-hidden="true" className="state-notice-icon">
      {icon}
    </span>
    {title && <Title className="state-notice-title">{title}</Title>}
    {body && <p className="state-notice-body">{body}</p>}
    {children}
    {actions.length > 0 && (
      <div className="state-notice-actions">
        {actions.map(({ id, label, onClick, quiet = false }) => (
          <Button
            key={id ?? label}
            className={classNames("state-notice-action", { "state-notice-action-quiet": quiet })}
            onClick={onClick}
          >
            {label}
          </Button>
        ))}
      </div>
    )}
  </div>
)

export default StateNotice
