import "./SmartViews.css"

import { Button, Input, Modal } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useState } from "react"
import { useLocation, useNavigate } from "react-router"

import AccessibleModal from "@/components/ui/AccessibleModal"
import SharedChoicesWarning from "@/components/ui/SharedChoicesWarning"
import useChoicesPlace from "@/hooks/useChoicesPlace"
import { polyglotState } from "@/hooks/useLanguage"
import { listStatusState } from "@/store/contentState"
import { catalogCategoriesState, catalogFeedsState } from "@/store/dataState"
import { homeIdentityState } from "@/store/homePageState"
import { settingsState } from "@/store/settingsState"
import { requestSmartViewOpen } from "@/store/smartViewActions"
import { smartViewsState, updateSmartViews } from "@/store/smartViewsState"
import { isArticleListDateFilterActive } from "@/utils/article-list-filter-scope"
import { confirmDialogProps, destructiveConfirmButtonProps } from "@/utils/confirm-dialog"
import { downloadFile } from "@/utils/file"
import { getHomeIdentityKey } from "@/utils/home-page"
import {
  canOpenSmartView,
  describeSmartView,
  getSmartViews,
  moveSmartView,
  normalizeSmartViewDate,
  resolveSmartViewName,
  sanitizeSmartView,
  suggestSmartViewName,
} from "@/utils/smart-views"

/**
 * The saved views of the search. The search dialog explains them only once there is one, or
 * something to save as one; the panel the reader opens by name on a phone always does (`showEmpty`).
 */
const SmartViews = ({
  filterDate,
  query,
  showEmpty = false,
  source,
  sourceId,
  onClose,
  onOpenView,
}) => {
  const { polyglot } = useStore(polyglotState)
  const identity = useStore(homeIdentityState)
  const storage = useStore(smartViewsState)
  const settings = useStore(settingsState)
  // Saving during a search stores the status of the list now, not always the saved setting.
  const listStatus = useStore(listStatusState)
  const feeds = useStore(catalogFeedsState)
  const categories = useStore(catalogCategoriesState)
  const place = useChoicesPlace()
  const navigate = useNavigate()
  const location = useLocation()
  const [name, setName] = useState("")
  const [message, setMessage] = useState("")
  const [renaming, setRenaming] = useState(/** @type {Object | null} */ (null))
  const [renameDraft, setRenameDraft] = useState("")
  const key = getHomeIdentityKey(identity)
  const views = getSmartViews(storage, key)
  const t = polyglot.t.bind(polyglot)
  const sourceName = (view) => {
    if (view.source === "feed") {
      return (
        feeds.find((item) => Number(item.id) === Number(view.sourceId))?.title ??
        t("smart_views.unavailable_feed", { id: view.sourceId })
      )
    }
    if (view.source === "category") {
      return (
        categories.find((item) => Number(item.id) === Number(view.sourceId))?.title ??
        t("smart_views.unavailable_category", { id: view.sourceId })
      )
    }
    return null
  }
  const draftView = (viewName, id) => ({
    id,
    name: viewName,
    query,
    source,
    sourceId,
    filterDate: normalizeSmartViewDate(filterDate),
    showStatus: listStatus,
    orderBy: settings.orderBy,
    orderDirection: settings.orderDirection,
  })
  const names = views.map((view) => view.name)
  // While a view is active the list holds its own status/sort, which is what a save captures.
  const canSave =
    Boolean(query.trim()) || isArticleListDateFilterActive({ from: source, filterDate })
  const suggestion = canSave
    ? suggestSmartViewName(draftView("x", "draft"), sourceName(draftView("x", "draft")), names, t)
    : ""
  const save = () => {
    let sequence = 1
    while (views.some((view) => view.id === `view-${sequence}`)) {
      sequence += 1
    }
    const id = `view-${sequence}`
    const candidate = draftView("x", id)
    const resolved = resolveSmartViewName(name, candidate, sourceName(candidate), names, t)
    const view = sanitizeSmartView({ ...candidate, name: resolved.name })
    if (!view) {
      setMessage(t("smart_views.nothing_to_save"))
      return
    }
    try {
      updateSmartViews(key, (current) => [...current, view])
      setName("")
      setMessage(
        resolved.generated
          ? t("smart_views.saved_named", { name: view.name })
          : t("smart_views.saved"),
      )
    } catch {
      setMessage(t("smart_views.save_error"))
    }
  }
  const edit = (update) => {
    try {
      updateSmartViews(key, update)
      setMessage("")
    } catch {
      setMessage(t("smart_views.update_error"))
    }
  }
  const open = (view) => {
    if (!canOpenSmartView(view, feeds, categories)) {
      setMessage(t("smart_views.open_unavailable"))
      return
    }
    const targetPath = requestSmartViewOpen({ key, view, originPath: location.pathname })
    onOpenView()
    onClose()
    navigate(targetPath)
  }
  const exportViews = async () => {
    try {
      await downloadFile(
        JSON.stringify({ version: 1, views }, null, 2),
        "newsflux-smart-views.json",
        "application/json",
      )
    } catch {
      setMessage(t("smart_views.export_error"))
    }
  }
  const submitRename = () => {
    // The rename dialog only opens with a view selected (renaming is set), so the spread and the
    // id read below are safe; the type cannot see the dialog's guard.
    const view = /** @type {Object} */ (renaming)
    const renamed = sanitizeSmartView({ ...view, name: renameDraft })
    if (!renamed) {
      setMessage(t("smart_views.invalid_name"))
      return
    }
    setRenaming(null)
    edit((current) => current.map((item) => (item.id === view.id ? renamed : item)))
  }
  const confirmDelete = (view) => {
    Modal.confirm({
      ...confirmDialogProps,
      cancelText: polyglot.t("search.cancel"),
      okButtonProps: destructiveConfirmButtonProps,
      okText: t("smart_views.delete_confirm"),
      title: t("smart_views.delete_title", { name: view.name }),
      onOk: () => edit((current) => current.filter((item) => item.id !== view.id)),
    })
  }
  const confirmReset = () => {
    Modal.confirm({
      ...confirmDialogProps,
      cancelText: polyglot.t("search.cancel"),
      content: <SharedChoicesWarning phrase="choices.views_also" />,
      okButtonProps: destructiveConfirmButtonProps,
      okText: t("smart_views.reset_confirm"),
      title: t("smart_views.reset_title"),
      onOk: () => edit(() => []),
    })
  }
  if (!showEmpty && views.length === 0 && (!canSave || source === "home")) {
    return null
  }
  return (
    <section aria-label={t("smart_views.title")} className="smart-views">
      <h3>{t("smart_views.title")}</h3>
      <p>
        {t("smart_views.description")} {place}
      </p>
      {!key && <p>{t("smart_views.unavailable_account")}</p>}
      {key && (
        <>
          {source !== "home" && (
            <div className="smart-views__save">
              <Input
                aria-label={t("smart_views.view_name")}
                maxLength={100}
                placeholder={suggestion || t("smart_views.view_name")}
                value={name}
                onChange={setName}
              />
              <Button disabled={!canSave} onClick={save}>
                {t("smart_views.save_view")}
              </Button>
            </div>
          )}
          {views.length === 0 ? (
            <p>{t("smart_views.empty")}</p>
          ) : (
            <ul className="smart-views__list">
              {views.map((view, index) => (
                <li key={view.id} className="smart-views__item">
                  <strong className="smart-views__name">{view.name}</strong>
                  <span className="smart-views__metadata">
                    {describeSmartView(view, sourceName(view), t)}
                  </span>
                  {view.query && <div className="smart-views__query">{view.query}</div>}
                  <div className="smart-views__actions">
                    <Button
                      aria-label={t("smart_views.open_named", { name: view.name })}
                      size="mini"
                      onClick={() => open(view)}
                    >
                      {t("smart_views.open")}
                    </Button>
                    <Button
                      aria-label={t("smart_views.rename_named", { name: view.name })}
                      size="mini"
                      onClick={() => {
                        setRenameDraft(view.name)
                        setRenaming(view)
                      }}
                    >
                      {t("smart_views.rename")}
                    </Button>
                    <Button
                      aria-label={t("smart_views.move_up_named", { name: view.name })}
                      disabled={index === 0}
                      size="mini"
                      onClick={() => edit((current) => moveSmartView(current, view.id, -1))}
                    >
                      ↑
                    </Button>
                    <Button
                      aria-label={t("smart_views.move_down_named", { name: view.name })}
                      disabled={index === views.length - 1}
                      size="mini"
                      onClick={() => edit((current) => moveSmartView(current, view.id, 1))}
                    >
                      ↓
                    </Button>
                    <Button
                      aria-label={t("smart_views.delete_named", { name: view.name })}
                      size="mini"
                      onClick={() => confirmDelete(view)}
                    >
                      {t("smart_views.delete")}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {views.length > 0 && (
            <div className="smart-views__actions smart-views__bulk-actions">
              <Button size="mini" onClick={exportViews}>
                {t("smart_views.export")}
              </Button>
              <Button size="mini" onClick={confirmReset}>
                {t("smart_views.reset")}
              </Button>
            </div>
          )}
        </>
      )}
      <p role="status">{message}</p>
      {renaming && (
        <AccessibleModal
          unmountOnExit
          visible
          cancelText={polyglot.t("search.cancel")}
          className="modal-style"
          closeLabel={t("actions.close_dialog", { name: t("smart_views.rename_title") })}
          dialogLabel={t("smart_views.rename_title")}
          okButtonProps={{ disabled: !renameDraft.trim() }}
          okText={t("smart_views.rename_confirm")}
          title={t("smart_views.rename_title")}
          onCancel={() => setRenaming(null)}
          onOk={submitRename}
        >
          <Input
            autoFocus
            aria-label={t("smart_views.view_name")}
            maxLength={100}
            placeholder={t("smart_views.view_name")}
            value={renameDraft}
            onChange={setRenameDraft}
            onPressEnter={submitRename}
          />
        </AccessibleModal>
      )}
    </section>
  )
}
export default SmartViews
