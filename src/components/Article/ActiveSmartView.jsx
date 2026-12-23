import { Button } from "@arco-design/web-react"
import { IconClose, IconFilter } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"

import { polyglotState } from "@/hooks/useLanguage"
import { catalogCategoriesState, catalogFeedsState } from "@/store/dataState"
import { leaveSmartView } from "@/store/smartViewActions"
import { activeSmartViewState, smartViewsState } from "@/store/smartViewsState"
import { getSmartViewChips, getSmartViews } from "@/utils/smart-views"

// Header banner that makes an active Smart View explicit: its name, its predicates as chips and
// one action that leaves the view and returns to the underlying scope.
const ActiveSmartView = () => {
  const { polyglot } = useStore(polyglotState)
  const active = useStore(activeSmartViewState)
  const storage = useStore(smartViewsState)
  const feeds = useStore(catalogFeedsState)
  const categories = useStore(catalogCategoriesState)

  if (!active) {
    return null
  }
  const t = polyglot.t.bind(polyglot)

  const view = getSmartViews(storage, active.key).find((item) => item.id === active.view.id)
  if (!view) {
    return null
  }
  const catalog = view.source === "feed" ? feeds : view.source === "category" ? categories : []
  const sourceName = catalog.find((item) => Number(item.id) === view.sourceId)?.title ?? null

  return (
    <section
      aria-label={t("smart_views.active_region", { name: view.name })}
      className="active-smart-view"
    >
      <div className="active-smart-view__header">
        <IconFilter aria-hidden="true" className="active-smart-view__icon" />
        <div className="active-smart-view__title">
          <span className="active-smart-view__eyebrow">{t("smart_views.eyebrow")}</span>
          <strong className="active-smart-view__name">{view.name}</strong>
        </div>
        <Button
          className="active-smart-view__leave"
          icon={<IconClose aria-hidden="true" />}
          size="small"
          type="text"
          onClick={leaveSmartView}
        >
          {t("smart_views.leave")}
        </Button>
      </div>
      <ul aria-label={t("smart_views.filters")} className="active-smart-view__chips">
        {getSmartViewChips(view, sourceName, t).map((chip) => (
          <li key={chip.id} className="active-smart-view__chip" data-chip={chip.id}>
            {chip.label}
          </li>
        ))}
      </ul>
      <span className="a11y-visually-hidden" role="status">
        {t("smart_views.active_status", { name: view.name })}
      </span>
    </section>
  )
}

export default ActiveSmartView
