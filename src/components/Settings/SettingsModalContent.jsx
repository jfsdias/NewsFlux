import { Button, Spin } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { Component, lazy, Suspense } from "react"

import { polyglotState } from "@/hooks/useLanguage"
import { loadSettingsTabs } from "@/utils/settings-loader"

// Full screen, Settings brings its own way out; until it arrives, this one shows after a moment
// (Main.css). The desktop dialog has its cross.
const SettingsLoadingState = ({ closeLabel, label, onClose }) => (
  <div className="settings-modal-loading">
    <div aria-busy="true" className="settings-modal-loading-status" role="status">
      <Spin aria-hidden="true" />
      <span>{label}</span>
    </div>
    <Button className="settings-modal-loading-close" onClick={onClose}>
      {closeLabel}
    </Button>
  </div>
)

const SettingsLoadErrorState = ({
  closeLabel,
  description,
  retryLabel,
  title,
  onClose,
  onRetry,
}) => (
  <div className="settings-modal-load-error" role="alert">
    <h2 className="settings-modal-load-error-title">{title}</h2>
    <p className="settings-modal-load-error-description">{description}</p>
    <div className="settings-modal-load-error-actions">
      <Button autoFocus type="primary" onClick={onRetry}>
        {retryLabel}
      </Button>
      <Button onClick={onClose}>{closeLabel}</Button>
    </div>
  </div>
)

let cachedSettingsTabs = lazy(loadSettingsTabs)

const createSettingsTabsLoadState = () => ({
  hasError: false,
  LazySettingsTabs: cachedSettingsTabs,
})

const resetCachedSettingsTabs = () => {
  cachedSettingsTabs = lazy(loadSettingsTabs)
}

class SettingsTabsBoundary extends Component {
  state = createSettingsTabsLoadState()

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error, errorInfo) {
    resetCachedSettingsTabs()
    console.error("Failed to load settings:", error, errorInfo)
  }

  handleRetry = () => this.setState(createSettingsTabsLoadState())

  render() {
    const {
      activeTab,
      closeLabel,
      compactPage,
      errorDescription,
      errorTitle,
      loadingLabel,
      retryLabel,
      onClose,
      onCompactPageChange,
      onTabChange,
    } = this.props
    const { hasError, LazySettingsTabs } = this.state

    if (hasError) {
      return (
        <SettingsLoadErrorState
          closeLabel={closeLabel}
          description={errorDescription}
          retryLabel={retryLabel}
          title={errorTitle}
          onClose={onClose}
          onRetry={this.handleRetry}
        />
      )
    }

    return (
      <Suspense
        fallback={
          <SettingsLoadingState closeLabel={closeLabel} label={loadingLabel} onClose={onClose} />
        }
      >
        <LazySettingsTabs
          activeTab={activeTab}
          compactPage={compactPage}
          onClose={onClose}
          onCompactPageChange={onCompactPageChange}
          onTabChange={onTabChange}
        />
      </Suspense>
    )
  }
}

const SettingsModalContent = ({
  activeTab,
  compactPage,
  onClose,
  onCompactPageChange,
  onTabChange,
}) => {
  const { polyglot } = useStore(polyglotState)

  return (
    <SettingsTabsBoundary
      activeTab={activeTab}
      compactPage={compactPage}
      errorDescription={polyglot.t("settings.load_error_description")}
      errorTitle={polyglot.t("settings.load_error")}
      loadingLabel={polyglot.t("settings.loading")}
      retryLabel={polyglot.t("actions.retry")}
      closeLabel={polyglot.t("actions.close_dialog", {
        name: polyglot.t("sidebar.settings"),
      })}
      onClose={onClose}
      onCompactPageChange={onCompactPageChange}
      onTabChange={onTabChange}
    />
  )
}

export default SettingsModalContent
