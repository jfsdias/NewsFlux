import { Input, Message } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useState } from "react"

import SettingItem from "./SettingItem"

import { normalizeReaderAddress, readerAddressState } from "@/store/nativeAppState"

import "./PhoneSettings.css"

/** Phone app: the NewsFlux web address, which serves the optional services. */
const ReaderAddress = ({ polyglot }) => {
  const saved = useStore(readerAddressState)
  const [draft, setDraft] = useState(/** @type {string | null} */ (null))
  const commit = () => {
    if (draft === null) {
      return
    }
    const address = normalizeReaderAddress(draft)
    if (address === null) {
      Message.error(polyglot.t("login.reader_address_error"))
      return
    }
    readerAddressState.set(address)
    setDraft(null)
  }
  return (
    <SettingItem
      description={polyglot.t("login.reader_address_hint")}
      title={polyglot.t("login.reader_address_label")}
    >
      <Input
        aria-label={polyglot.t("login.reader_address_label")}
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect="off"
        className="phone-settings-address"
        inputMode="url"
        placeholder={polyglot.t("login.reader_address_placeholder")}
        spellCheck={false}
        value={draft ?? saved}
        onBlur={commit}
        onChange={(value) => setDraft(value)}
        onPressEnter={commit}
      />
    </SettingItem>
  )
}

export default ReaderAddress
