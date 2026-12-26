import { useStore } from "@nanostores/react"
import classNames from "classnames"

import AccessibleModal from "@/components/ui/AccessibleModal"
import { polyglotState } from "@/hooks/useLanguage"
import bookFoldState from "@/store/bookFoldState"

import "./HomeSheet.css"

/**
 * Bottom sheet on phones, centred dialog on wider screens. Built on AccessibleModal so it traps
 * focus, closes on Escape and returns focus to the control that opened it. On an open book it sits on
 * one `page`: the right one, unless the control that opened it is on the left.
 *
 * @param {Record<string, any>} props
 */
const HomeSheet = ({
  afterClose,
  children,
  className,
  fallbackFocusSelector = ".home-tools-trigger",
  onClose,
  page = "right",
  restoreFocus,
  returnFocusRef,
  title,
  visible,
}) => {
  const { polyglot } = useStore(polyglotState)
  const bookFold = useStore(bookFoldState)
  return (
    <AccessibleModal
      afterClose={afterClose}
      alignCenter={false}
      className={classNames("home-sheet", { "home-sheet-left-page": page === "left" }, className)}
      closeLabel={polyglot.t("home_page.sheet_close")}
      dialogLabel={title}
      fallbackFocusSelector={fallbackFocusSelector}
      footer={null}
      restoreFocus={restoreFocus}
      returnFocusRef={returnFocusRef}
      title={<span className="home-sheet-title">{title}</span>}
      visible={visible}
      wrapClassName="home-sheet-wrapper"
      wrapStyle={
        bookFold
          ? {
              "--nf-fold-left": `${bookFold.hingeLeft}px`,
              "--nf-fold-right": `${bookFold.rightLeft}px`,
            }
          : undefined
      }
      onCancel={onClose}
    >
      {children}
    </AccessibleModal>
  )
}

export default HomeSheet
