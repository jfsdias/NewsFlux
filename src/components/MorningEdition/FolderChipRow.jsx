import classNames from "classnames"

/**
 * The magazine's table of contents: one chip per section (a Miniflux folder with stories in this
 * session), plus All. A chip jumps to the section's first page; the current page's section is
 * pressed. The outer screen has no room for a row, so the same choice is a compact pill (a native
 * select, which phones present as their own picker). CSS shows one or the other by height.
 *
 * `folders`: [{ id: "all" | "<category id>", name, count }], first one is All. Discover reuses the
 * chips for its topics: without a `count` a chip is just its name, and `label` names the group.
 */
export const FolderChips = ({
  folders,
  label,
  onSelect,
  polyglot,
  selected,
  className = "morning-chips",
}) => (
  <div
    aria-label={label ?? polyglot.t("morning_edition.sections")}
    className={className}
    role="group"
  >
    {folders.map(({ count, id, name }) => {
      const isActive = id === selected
      return (
        <button
          key={id}
          aria-pressed={isActive}
          className={classNames("morning-chip", { "morning-chip--active": isActive })}
          type="button"
          aria-label={
            count === undefined
              ? undefined
              : polyglot.t("sidebar.unread_count_aria", { label: name, count })
          }
          onClick={() => onSelect(id)}
        >
          <span className="morning-chip-name">{name}</span>
          {count !== undefined && <span className="morning-chip-count">{count}</span>}
        </button>
      )
    })}
  </div>
)

export const FolderPill = ({ folders, onSelect, polyglot, selected }) => (
  <label className="morning-folder-pill">
    <span className="a11y-visually-hidden">{polyglot.t("morning_edition.section")}</span>
    <select value={selected} onChange={(event) => onSelect(event.target.value)}>
      {folders.map(({ count, id, name }) => (
        <option key={id} value={id}>
          {polyglot.t("morning_edition.folder_option", { name, count })}
        </option>
      ))}
    </select>
  </label>
)
