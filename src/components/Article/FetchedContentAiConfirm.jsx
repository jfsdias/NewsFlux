import { Button, Modal } from "@arco-design/web-react"

import { confirmDialogProps } from "@/utils/confirm-dialog"

/**
 * Asks before an AI tool saves fetched content in Miniflux, which replaces the feed's short
 * version for every app that reads the account. "Use short version" (offered while Miniflux holds
 * it) lets the AI read that text instead; the full text stays on screen. Resolves "save", "short"
 * or "cancel"; closing the dialog any other way is "cancel".
 */
const confirmFetchedContentForAi = (polyglot, { allowShort = true } = {}) =>
  new Promise((resolve) => {
    let dialog = /** @type {{ close: Function } | null} */ (null)
    let settled = false
    const choose = (choice) => {
      if (settled) {
        return
      }
      settled = true
      dialog?.close()
      resolve(choice)
    }

    dialog = Modal.confirm({
      ...confirmDialogProps,
      className: `${confirmDialogProps.className} fetched-content-ai-confirm`,
      title: polyglot.t("ai_tasks.fetched_save_title"),
      content: <p>{polyglot.t("ai_tasks.fetched_save_content")}</p>,
      footer: (
        <>
          <Button type="primary" onClick={() => choose("save")}>
            {polyglot.t("ai_tasks.fetched_save_confirm")}
          </Button>
          {allowShort && (
            <Button onClick={() => choose("short")}>
              {polyglot.t("ai_tasks.fetched_use_short")}
            </Button>
          )}
          <Button onClick={() => choose("cancel")}>{polyglot.t("search.cancel")}</Button>
        </>
      ),
      onCancel: () => choose("cancel"),
    })
  })

export default confirmFetchedContentForAi
