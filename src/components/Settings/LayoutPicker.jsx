import { useStore } from "@nanostores/react"

import { polyglotState } from "@/hooks/useLanguage"
import { ARTICLE_LIST_LAYOUT_OPTIONS } from "@/utils/settings-options"

import "./LayoutPicker.css"

const Photo = (props) => <rect className="layout-thumb-photo" {...props} />
const Card = (props) => <rect className="layout-thumb-card" rx="5" {...props} />
const Title = (props) => <rect className="layout-thumb-title" height="4" rx="2" {...props} />
const Meta = (props) => <rect className="layout-thumb-meta" height="3" rx="1.5" {...props} />
const Rule = ({ y }) => <rect className="layout-thumb-rule" height="1" width="88" x="6" y={y} />

// Each layout as a phone shows it (100 × 84), in the theme's greys: the shape, not a story.
const THUMBS = {
  column: [0, 28, 56].map((y) => (
    <g key={y} transform={`translate(0 ${y})`}>
      <Card height="24" width="88" x="6" y="4" />
      <Title width="44" x="12" y="9" />
      <Meta width="26" x="12" y="19" />
      <Photo height="16" rx="3" width="16" x="73" y="8" />
    </g>
  )),
  list: [0, 14, 28, 42, 56, 70].map((y, index) => (
    <g key={y} transform={`translate(0 ${y})`}>
      <Meta width={[22, 30, 18, 26, 20, 28][index]} x="6" y="3" />
      <Title width={[80, 72, 86, 76, 82, 70][index]} x="6" y="8" />
      <Rule y="14" />
    </g>
  )),
  card: [0, 58].map((y) => (
    <g key={y} transform={`translate(0 ${y})`}>
      <Card height="54" width="88" x="6" y="4" />
      <path className="layout-thumb-photo" d="M11 4h78a5 5 0 0 1 5 5v25H6V9a5 5 0 0 1 5-5Z" />
      <Title width="58" x="12" y="40" />
      <Meta width="34" x="12" y="49" />
    </g>
  )),
  editorial: [
    <g key="lead">
      <Meta width="24" x="6" y="8" />
      <Title height="5" width="46" x="6" y="16" />
      <Title height="5" width="34" x="6" y="24" />
      <Photo height="34" rx="4" width="34" x="60" y="5" />
      <Rule y="44" />
    </g>,
    ...[45, 65].map((y) => (
      <g key={y} transform={`translate(0 ${y})`}>
        <Meta width="20" x="6" y="4" />
        <Title width="54" x="6" y="10" />
        <Photo height="13" rx="3" width="13" x="81" y="3" />
        <Rule y="19" />
      </g>
    )),
  ],
}

/** The list layouts as small pictures of themselves, one radio each. */
const LayoutPicker = ({ label, value, onChange }) => {
  const { polyglot } = useStore(polyglotState)

  return (
    <fieldset className="layout-picker">
      <legend className="visually-hidden">{label}</legend>
      {ARTICLE_LIST_LAYOUT_OPTIONS.map((option) => (
        <label key={option.value} className="layout-picker-option">
          <svg aria-hidden="true" className="layout-thumb" viewBox="0 0 100 84">
            {THUMBS[option.value]}
          </svg>
          <span className="layout-picker-choice">
            <input
              checked={option.value === value}
              className="layout-picker-input"
              name="article-list-layout"
              type="radio"
              value={option.value}
              onChange={() => onChange(option.value)}
            />
            <span className="layout-picker-name">{polyglot.t(option.labelKey)}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}

export default LayoutPicker
