import { Button, Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"

import SettingItem from "./SettingItem"

import { polyglotState } from "@/hooks/useLanguage"
import { correctionCountState, forgetLearned } from "@/store/notNewsLearningState"
import { settingsState, updateSettings } from "@/store/settingsState"
import { MIN_CORRECTIONS } from "@/utils/not-news/learn"
import { showOwnerMarkToast } from "@/utils/owner-mark-feedback"

/** Whether the app learns from the types the reader corrects, how much it has, and a way to forget it. */
const NotNewsLearning = () => {
  const { polyglot } = useStore(polyglotState)
  const { learnNotNews } = useStore(settingsState, { keys: ["learnNotNews"] })
  const count = useStore(correctionCountState)
  const title = polyglot.t("settings.learn_not_news_label")

  return (
    <>
      <SettingItem
        description={polyglot.t("settings.learn_not_news_description", { count: MIN_CORRECTIONS })}
        title={title}
      >
        <Switch
          aria-label={title}
          checked={learnNotNews}
          onChange={(value) => updateSettings({ learnNotNews: value })}
        />
      </SettingItem>
      {count > 0 && (
        <SettingItem
          description={polyglot.t("settings.learned_not_news_description")}
          title={polyglot.t("settings.learned_not_news", { smart_count: count })}
        >
          <Button
            data-testid="forget-not-news"
            onClick={() =>
              showOwnerMarkToast({
                message: polyglot.t("settings.learned_not_news_forgotten"),
                undo: forgetLearned(),
                undoLabel: polyglot.t("actions.undo"),
              })
            }
          >
            {polyglot.t("settings.learned_not_news_forget")}
          </Button>
        </SettingItem>
      )}
    </>
  )
}

export default NotNewsLearning
