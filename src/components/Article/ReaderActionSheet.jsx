import { cloneElement } from "react"

import AccessibleModal from "@/components/ui/AccessibleModal"
import { useReaderThemeAttribute } from "@/hooks/useReaderSurface"
import "./ReaderTextSheet.css"
import "./ReaderActionSheet.css"

/**
 * Tier 2 of the reader action hierarchy on compact windows: the grouped "More" bottom sheet.
 * Every item is icon + text with a 44px target. Choosing an item closes the sheet first. Opening
 * it focuses the title, not an item: a tap lands nowhere, and screen readers start at the top.
 *
 * @param {{
 *   afterClose?: () => void,
 *   children?: import("react").ReactNode,
 *   closeLabel: string,
 *   fallbackFocusSelector?: string,
 *   groups: Array<{ key: string, label: string, items: Array<{ key: string, label: string, Icon: import("react").ElementType, disabled?: boolean, busy?: boolean, keepOpen?: boolean, onClick: () => void }> }>,
 *   label: string,
 *   onClose: () => void,
 *   title: string,
 *   visible: boolean,
 * }} props `children` take the place of the groups.
 */
const ReaderActionSheet = ({
  afterClose,
  children,
  closeLabel,
  fallbackFocusSelector,
  groups,
  label,
  onClose,
  title,
  visible,
}) => {
  const readerTheme = useReaderThemeAttribute()

  return (
    <AccessibleModal
      maskClosable
      unmountOnExit
      afterClose={afterClose}
      className="reader-sheet reader-action-sheet"
      closeLabel={closeLabel}
      dialogLabel={label}
      fallbackFocusSelector={fallbackFocusSelector}
      footer={null}
      modalRender={(modal) => cloneElement(modal, { "data-reader-theme": readerTheme })}
      visible={visible}
      wrapClassName="reader-sheet-wrap"
      title={
        // Not in the tab order; the focus lock picks it first (data-autofocus).
        <span data-autofocus className="reader-action-sheet__title" tabIndex={-1}>
          {title}
        </span>
      }
      onCancel={onClose}
    >
      {children ??
        groups
          .filter(({ items }) => items.length > 0)
          .map(({ items, key, label: groupLabel }) => (
            <section key={key} aria-label={groupLabel} className="reader-action-sheet__group">
              <h3 className="reader-action-sheet__heading">{groupLabel}</h3>
              {items.map(
                ({ busy, disabled, Icon, key: itemKey, keepOpen, label: itemLabel, onClick }) => (
                  <button
                    key={itemKey}
                    aria-busy={busy || undefined}
                    className="reader-action-sheet__item"
                    data-action={itemKey}
                    disabled={disabled}
                    type="button"
                    onClick={() => {
                      if (!keepOpen) {
                        onClose()
                      }
                      onClick()
                    }}
                  >
                    <Icon aria-hidden="true" />
                    <span>{itemLabel}</span>
                  </button>
                ),
              )}
            </section>
          ))}
    </AccessibleModal>
  )
}

export default ReaderActionSheet
