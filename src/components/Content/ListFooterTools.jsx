import { Button, Dropdown } from "@arco-design/web-react"
import { IconClockCircle, IconRefresh } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"

import CustomTooltip from "@/components/ui/CustomTooltip"
import RailActionCell from "@/components/ui/RailActionCell"
import { listRailWordsState } from "@/hooks/useListRailFit"
import { listToolsState } from "@/store/settingsState"
import { resolveListRailVisibleButtons } from "@/utils/list-rail-buttons"
import { spokenName } from "@/utils/rail-cell"

const ListFooterTools = ({
  ageMenuTriggerRef,
  ageMenuVisible,
  agePresetMenu,
  isArticleListReady,
  isOlderReadDisabled,
  isRail,
  markOlderReadLabel,
  markingOlderRead,
  polyglot,
  refreshArticleList,
  setAgeMenuVisible,
  source,
  statusFilter,
}) => {
  // Rail windows: the owner chooses which of these stay (Settings > Appearance > List buttons);
  // the others are in the rail's More, which SearchAndSortBar renders.
  const chosen = resolveListRailVisibleButtons(useStore(listToolsState))
  const hasWords = useStore(listRailWordsState)
  const refreshLabel = polyglot.t("article_list.refresh_tooltip")
  const olderWord = isRail ? polyglot.t("article_list.rail.older") : null
  const refreshWord = isRail ? polyglot.t("article_list.rail.refresh") : null
  // Beside the rail the menu opens sideways; Arco's types leave "left" out.
  const menuSide = /** @type {object} */ (isRail ? { position: "left" } : {})
  return (
    <>
      {source !== "history" && (!isRail || chosen.includes("older")) && (
        <RailActionCell word={olderWord}>
          <Dropdown
            disabled={isOlderReadDisabled}
            droplist={agePresetMenu}
            popupVisible={ageMenuVisible}
            {...menuSide}
            trigger="click"
            onVisibleChange={setAgeMenuVisible}
          >
            <CustomTooltip mini content={markOlderReadLabel}>
              <span className="footer-button-slot">
                <Button
                  ref={ageMenuTriggerRef}
                  aria-expanded={ageMenuVisible}
                  aria-haspopup="menu"
                  aria-label={spokenName(markOlderReadLabel, olderWord)}
                  className={`nf-glass-control mark-older-read-trigger${isRail ? " list-rail-button" : ""}`}
                  disabled={isOlderReadDisabled}
                  icon={<IconClockCircle aria-hidden="true" />}
                  loading={markingOlderRead}
                  shape="circle"
                  size="small"
                />
              </span>
            </CustomTooltip>
          </Dropdown>
        </RailActionCell>
      )}
      {statusFilter}
      {(!isRail || chosen.includes("refresh")) && (
        <RailActionCell word={refreshWord}>
          <CustomTooltip mini content={refreshLabel} disabled={isRail && hasWords}>
            <Button
              aria-label={spokenName(refreshLabel, refreshWord)}
              className={`nf-glass-control${isRail ? " list-rail-button" : ""}`}
              icon={<IconRefresh aria-hidden="true" />}
              loading={!isArticleListReady}
              shape="circle"
              onClick={refreshArticleList}
            />
          </CustomTooltip>
        </RailActionCell>
      )}
    </>
  )
}

export default ListFooterTools
