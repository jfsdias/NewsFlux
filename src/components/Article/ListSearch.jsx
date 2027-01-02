import { Button, Input, Tooltip } from "@arco-design/web-react"
import { IconDown, IconQuestionCircle, IconUp } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { Fragment, memo, useEffect, useId, useRef, useState } from "react"

import SmartViews from "./SmartViews.jsx"

import AccessibleModal from "@/components/ui/AccessibleModal"
import { polyglotState } from "@/hooks/useLanguage"

// The query field shared by the search dialog and the compact inline search: same label, syntax
// help and Enter-to-search, so both keep the existing search semantics.
/**
 * @param {{ inputRef: import("react").RefObject<import("@arco-design/web-react/es/Input").RefInputType | null>,
 *   value: string, onCancel?: () => void, onChange: (value: string) => void,
 *   onConfirm: (value: string) => void }} props
 */
const SearchQueryInput = ({ inputRef, value, onCancel, onChange, onConfirm }) => {
  const { polyglot } = useStore(polyglotState)
  const tooltipLines = polyglot.t("search.article_tooltip").split("\n")

  const handleKeyDown = (event) => {
    if (event.key === "Enter") {
      onConfirm(value)
    } else if (event.key === "Escape" && onCancel) {
      event.preventDefault()
      event.stopPropagation()
      onCancel()
    }
  }

  return (
    <Input.Search
      ref={inputRef}
      allowClear
      aria-label={polyglot.t("search.article_input_label")}
      enterKeyHint="search"
      placeholder={polyglot.t("search.article_placeholder")}
      value={value}
      prefix={
        <Tooltip
          mini
          trigger={["hover", "click"]}
          content={
            <div>
              {tooltipLines.map((line, index) => (
                <Fragment key={`tooltip-line-${index}`}>
                  {line}
                  {index < tooltipLines.length - 1 && <br />}
                </Fragment>
              ))}
            </div>
          }
        >
          <Button
            aria-label={polyglot.t("search.syntax_help")}
            className="search-syntax-help"
            icon={<IconQuestionCircle aria-hidden="true" />}
            shape="circle"
            size="mini"
            type="text"
          />
        </Tooltip>
      }
      onChange={onChange}
      onKeyDown={handleKeyDown}
    />
  )
}

export const SearchModal = memo(
  /**
   * @param {{ value: string, visible: boolean, onCancel: () => void,
   *   onConfirm: (value: string) => void, onChange: (value: string) => void, source: string,
   *   sourceId: string | number | null, filterDate: string | null, onOpenView: () => void }} props
   */
  ({ value, visible, onCancel, onConfirm, onChange, source, sourceId, filterDate, onOpenView }) => {
    const { polyglot } = useStore(polyglotState)
    const searchInputRef = useRef(
      /** @type {import("@arco-design/web-react/es/Input").RefInputType | null} */ (null),
    )

    const handleAfterOpen = () => searchInputRef.current?.focus()

    const modalTitle = polyglot.t("search.search")

    return (
      <AccessibleModal
        afterOpen={handleAfterOpen}
        alignCenter={false}
        className="search-modal"
        closeLabel={polyglot.t("actions.close_dialog", { name: modalTitle })}
        title={modalTitle}
        visible={visible}
        footer={
          <>
            <Button onClick={onCancel}>{polyglot.t("search.cancel")}</Button>
            <Button type="primary" onClick={() => onConfirm(value)}>
              {polyglot.t("search.search")}
            </Button>
          </>
        }
        onCancel={onCancel}
      >
        <div className="search-modal-content">
          <SearchQueryInput
            inputRef={searchInputRef}
            value={value}
            onChange={onChange}
            onConfirm={onConfirm}
          />
        </div>
        {visible && (
          <SmartViews
            filterDate={filterDate}
            query={value}
            source={source}
            sourceId={sourceId}
            onClose={onCancel}
            onOpenView={onOpenView}
          />
        )}
      </AccessibleModal>
    )
  },
)
SearchModal.displayName = "SearchModal"

// Compact lists search in place: the field sits at the top of the list instead of in a dialog,
// and saved views stay one tap away, collapsed below it.
export const CompactSearchPanel = ({
  filterDate,
  id,
  source,
  sourceId,
  value,
  onCancel,
  onChange,
  onConfirm,
  onOpenView,
}) => {
  const { polyglot } = useStore(polyglotState)
  const [viewsOpen, setViewsOpen] = useState(false)
  const viewsId = useId()
  const inputRef = useRef(
    /** @type {import("@arco-design/web-react/es/Input").RefInputType | null} */ (null),
  )

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  return (
    <div className="list-search-panel" id={id} role="search">
      <div className="list-search-row">
        <SearchQueryInput
          inputRef={inputRef}
          value={value}
          onCancel={onCancel}
          onChange={onChange}
          onConfirm={onConfirm}
        />
        <Button className="list-search-cancel" type="text" onClick={onCancel}>
          {polyglot.t("search.cancel")}
        </Button>
      </div>
      <Button
        aria-controls={viewsId}
        aria-expanded={viewsOpen}
        className="list-search-views-toggle"
        icon={viewsOpen ? <IconUp aria-hidden="true" /> : <IconDown aria-hidden="true" />}
        type="text"
        onClick={() => setViewsOpen((open) => !open)}
      >
        {polyglot.t("search.saved_views")}
      </Button>
      <div hidden={!viewsOpen} id={viewsId}>
        {viewsOpen && (
          <SmartViews
            showEmpty
            filterDate={filterDate}
            query={value}
            source={source}
            sourceId={sourceId}
            onClose={onCancel}
            onOpenView={onOpenView}
          />
        )}
      </div>
    </div>
  )
}
