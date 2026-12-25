import { Input } from "@arco-design/web-react"
import { IconCheck, IconRight } from "@arco-design/web-react/icon"
import { useId, useState } from "react"

import AccessibleModal from "@/components/ui/AccessibleModal"
import { filterModelOptions, touchModelRows } from "@/utils/summary-model-options"

import "./HomePagePicker.css"

// Focusing the search, the dialog's first field, would open the keyboard over the list.
const focusClose = () =>
  globalThis.setTimeout(() => {
    const close = document.querySelector(".model-sheet .accessible-modal-close-button")
    if (close instanceof HTMLElement) {
      close.focus()
    }
  })

/**
 * The model picker for touch: a button with the chosen model, and the list in a page of its own (a
 * dialog, full screen on a phone). The list comes first: the search opens the keyboard only when
 * it is tapped. ModelCombobox, with the same props, is the picker for a mouse.
 */
const ModelSheetPicker = ({
  closeLabel,
  details,
  label,
  noResults,
  onChange,
  options,
  placeholder,
  value,
}) => {
  const detailsId = useId()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const selected = options.find((option) => option.value === value)
  const rows = touchModelRows(filterModelOptions(options, query))

  const choose = (option) => {
    onChange(option.value)
    setOpen(false)
  }

  return (
    <div className="ai-model-combobox">
      <button
        aria-describedby={details ? detailsId : undefined}
        aria-haspopup="dialog"
        className="ai-model-combobox__field ai-model-sheet-button"
        type="button"
        onClick={() => setOpen(true)}
      >
        <span className="visually-hidden">{`${label}: `}</span>
        <span className="ai-model-sheet-button__value">{selected?.label ?? placeholder}</span>
        <IconRight aria-hidden="true" />
      </button>
      {details && (
        <div className="ai-model-combobox__details" id={detailsId}>
          {details}
        </div>
      )}
      <AccessibleModal
        unmountOnExit
        afterClose={() => setQuery("")}
        afterOpen={focusClose}
        className="home-page-picker-modal model-sheet"
        closeLabel={closeLabel}
        dialogLabel={label}
        footer={null}
        title={label}
        visible={open}
        wrapClassName="home-page-picker-modal-wrapper"
        onCancel={() => setOpen(false)}
      >
        <Input.Search
          allowClear
          aria-label={placeholder}
          placeholder={placeholder}
          value={query}
          onChange={setQuery}
        />
        <div className="home-page-picker-content">
          {query.trim() && !rows.some((option) => option.type === "model") && (
            <div className="home-page-picker-empty" role="status">
              {noResults}
            </div>
          )}
          <div aria-label={label} className="home-page-target-list" role="radiogroup">
            {rows.map((option) => {
              const checked = option.value === value
              return (
                <button
                  key={`${option.type}:${option.value}`}
                  aria-checked={checked}
                  className={`home-page-target${checked ? " home-page-target-current" : ""}`}
                  disabled={option.disabled}
                  role="radio"
                  type="button"
                  onClick={() => choose(option)}
                >
                  <span className="home-page-target-copy">
                    <span className="home-page-target-label">{option.name}</span>
                    {option.detail && (
                      <span className="home-page-target-detail">{option.detail}</span>
                    )}
                  </span>
                  {checked && <IconCheck aria-hidden="true" className="home-page-target-check" />}
                </button>
              )
            })}
          </div>
        </div>
      </AccessibleModal>
    </div>
  )
}

export default ModelSheetPicker
