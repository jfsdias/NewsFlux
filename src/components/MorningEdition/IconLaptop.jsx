/**
 * A laptop, drawn like the app's Arco icons (48-unit grid, 4-unit stroke, currentColor), which
 * have no laptop of their own: Morning Edition's "Desk mode".
 */
const IconLaptop = ({ className, ...props }) => (
  <svg
    className={["arco-icon", className].filter(Boolean).join(" ")}
    fill="none"
    height="1em"
    stroke="currentColor"
    strokeWidth="4"
    viewBox="0 0 48 48"
    width="1em"
    {...props}
  >
    <rect height="22" rx="2" width="30" x="9" y="9" />
    <path d="M4 38h40M19 38v-3h10v3" />
  </svg>
)

export default IconLaptop
