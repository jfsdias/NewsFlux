import { IconUser } from "@arco-design/web-react/icon"

import useModalToggle from "@/hooks/useModalToggle"
import { formatHomeDate } from "@/utils/home-essentials"

import "./HomeHeader.css"

/**
 * Home header for compact and medium widths: the date as a small label above the page's only h1
 * ("Home", the same name as the navigation tab; "Today" is a different list), then the search control
 * (passed in, it owns the search dialog) and an account button that opens Settings. The existing
 * Settings entry points (drawer profile menu, desktop sidebar) are unchanged.
 */
const HomeHeader = ({ polyglot, search }) => {
  const { setSettingsModalVisible } = useModalToggle()
  return (
    <header className="home-header">
      <div className="home-header-title">
        <span className="home-header-date">{formatHomeDate()}</span>
        <h1 tabIndex={-1}>{polyglot.t("settings.post_login_page_option_home")}</h1>
      </div>
      {search}
      <button
        aria-haspopup="dialog"
        aria-label={polyglot.t("home_page.account_settings")}
        className="home-header-avatar"
        type="button"
        onClick={() => setSettingsModalVisible(true)}
      >
        <span>
          <IconUser aria-hidden="true" />
        </span>
      </button>
    </header>
  )
}

export default HomeHeader
