import { Select, Typography } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"

import NotNewsLearning from "./NotNewsLearning"
import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import { polyglotState } from "@/hooks/useLanguage"
import { settingsState, updateSettings } from "@/store/settingsState"
import { NOT_NEWS_KINDS } from "@/utils/not-news/rules"
import { NOT_NEWS_MODES } from "@/utils/not-news/verdict"

const NotNewsSettings = () => {
  const { polyglot } = useStore(polyglotState)
  const t = (key) => polyglot.t(key)
  const { notNewsModes } = useStore(settingsState, { keys: ["notNewsModes"] })

  return (
    <SettingSection title={t("settings.section_not_news")}>
      <Typography.Text type="secondary">{t("settings.not_news_description")}</Typography.Text>
      {NOT_NEWS_KINDS.map((kind) => {
        const title = t(`not_news.kinds.${kind}`)
        return (
          <SettingItem
            key={kind}
            description={t(`settings.not_news_${kind}_description`)}
            title={title}
          >
            <Select
              aria-label={title}
              className="input-select"
              data-testid={`setting-not-news-${kind}`}
              value={notNewsModes[kind]}
              onChange={(value) =>
                updateSettings({ notNewsModes: { ...notNewsModes, [kind]: value } })
              }
            >
              {NOT_NEWS_MODES.map((mode) => (
                <Select.Option key={mode} value={mode}>
                  {t(`settings.not_news_option_${mode}`)}
                </Select.Option>
              ))}
            </Select>
          </SettingItem>
        )
      })}
      <NotNewsLearning />
    </SettingSection>
  )
}

export default NotNewsSettings
