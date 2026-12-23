import useDateLabels, { useTimeLabels } from "@/hooks/useDateLabels"

/**
 * "2 hours ago" for a date, the only part of a row that is drawn again as time passes. `compact` is
 * the short form ("2 h"), unless the reader chose `detailed` times; `asOf` freezes the reference.
 * @param {{
 *   value: string,
 *   asOf?: number | string,
 *   className?: string,
 *   compact?: boolean,
 *   detailed?: boolean,
 * }} props
 */
const TimeLabel = ({ asOf, className, compact, detailed, value }) => {
  const { generateCompactRelativeTime, generateRelativeTime } = useTimeLabels()
  return (
    <time className={className} dateTime={value ?? undefined}>
      {compact && !detailed
        ? generateCompactRelativeTime(value)
        : generateRelativeTime(value, detailed, asOf)}
    </time>
  )
}

/** The whole date and time: "Monday · December 21, 2026 · 9:40 PM". */
export const FullDate = ({ value }) => {
  const { generateReadableDate } = useDateLabels()
  return <time dateTime={value}>{generateReadableDate(value)}</time>
}

export default TimeLabel
