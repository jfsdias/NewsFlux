import { Button } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { Component } from "react"

import "./ContentErrorBoundary.css"

import { polyglotState } from "@/hooks/useLanguage"
import { getContentErrorActions, shouldResetContentBoundary } from "@/utils/content-error-boundary"

const ContentErrorFallback = ({ originalUrl, onRetry }) => {
  const { polyglot } = useStore(polyglotState)
  const actions = getContentErrorActions(originalUrl)

  return (
    <div className="content-error-boundary" role="alert">
      <p className="content-error-boundary-title">{polyglot.t("content_error.title")}</p>
      <div className="content-error-boundary-actions">
        {actions.canRetry && (
          <Button size="small" onClick={onRetry}>
            {polyglot.t("actions.retry")}
          </Button>
        )}
        {actions.originalUrl && (
          <a
            className="content-error-boundary-link"
            href={actions.originalUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            {polyglot.t("reader_chrome.open_original")}
          </a>
        )}
      </div>
    </div>
  )
}

// Contains a render error to one part of the screen (article body, lightbox, player) so the rest
// of the route keeps working. Mirrors the class-based boundaries in routes and Settings.
class ContentErrorBoundary extends Component {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error, errorInfo) {
    console.error(`Failed to display ${this.props.label ?? "content"}:`, error, errorInfo)
  }

  componentDidUpdate(previousProps) {
    if (
      shouldResetContentBoundary({
        hasError: this.state.hasError,
        previousResetKey: previousProps.resetKey,
        resetKey: this.props.resetKey,
      })
    ) {
      this.setState({ hasError: false })
    }
  }

  handleRetry = () => this.setState({ hasError: false })

  render() {
    if (this.state.hasError) {
      return (
        <ContentErrorFallback originalUrl={this.props.originalUrl} onRetry={this.handleRetry} />
      )
    }

    return this.props.children
  }
}

export default ContentErrorBoundary
