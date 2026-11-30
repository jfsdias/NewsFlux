import { IconUser } from "@arco-design/web-react/icon"

import useModalToggle from "@/hooks/useModalToggle"
import { formatHomeDate } from "@/utils/home-essentials"

import "./HomeHeader.css"

/**
 * Home header for compact and medium widths: screen title with the date, then the search control
 * (passed in, it owns the search dialog) and an account button that opens Settings. The existing
 * Settings entry points (drawer profile menu, desktop sidebar) are unchanged.
 */
const HomeHeader = ({ polyglot, search }) => {
  const { setSettingsModalVisible } = useModalToggle()
  return (
    <header className="home-header">
      <div className="home-header-title">
        <h1>{polyglot.t("sidebar.today")}</h1>
        <span className="home-header-date">{formatHomeDate()}</span>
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
