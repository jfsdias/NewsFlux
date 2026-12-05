import { useStore } from "@nanostores/react"

import AccessibleModal from "@/components/ui/AccessibleModal"
import { polyglotState } from "@/hooks/useLanguage"

import "./HomeSheet.css"

/**
 * Bottom sheet on phones, centred dialog on wider screens. Built on AccessibleModal so it traps
 * focus, closes on Escape and returns focus to the control that opened it.
 */
const HomeSheet = ({ children, onClose, returnFocusRef, title, visible }) => {
  const { polyglot } = useStore(polyglotState)
  return (
    <AccessibleModal
      alignCenter={false}
      className="home-sheet"
      closeLabel={polyglot.t("home_page.sheet_close")}
      dialogLabel={title}
      fallbackFocusSelector=".home-tools-trigger"
      footer={null}
      returnFocusRef={returnFocusRef}
      title={<span className="home-sheet-title">{title}</span>}
      visible={visible}
      wrapClassName="home-sheet-wrapper"
      onCancel={onClose}
    >
      {children}
    </AccessibleModal>
  )
}

export default HomeSheet
