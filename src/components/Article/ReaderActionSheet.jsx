import AccessibleModal from "@/components/ui/AccessibleModal"
import "./ReaderTextSheet.css"
import "./ReaderActionSheet.css"

/**
 * Tier 2 of the reader action hierarchy on compact windows: the grouped "More" bottom sheet.
 * Every item is icon + text with a 44px target. Choosing an item closes the sheet first.
 *
 * @param {{ groups: Array<{ key: string, label: string, items: Array<{ key: string, label: string, Icon: import("react").ElementType, disabled?: boolean, busy?: boolean, keepOpen?: boolean, onClick: () => void }> }> }} props
 */
const ReaderActionSheet = ({ children, closeLabel, groups, label, onClose, title, visible }) => (
  <AccessibleModal
    maskClosable
    unmountOnExit
    className="reader-sheet reader-action-sheet"
    closeLabel={closeLabel}
    dialogLabel={label}
    footer={null}
    title={title}
    visible={visible}
    wrapClassName="reader-sheet-wrap"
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

export default ReaderActionSheet
