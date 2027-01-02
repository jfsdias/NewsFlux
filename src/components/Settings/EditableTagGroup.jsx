import { Button, Space } from "@arco-design/web-react"
import { IconPlus, IconRefresh } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useEffect, useRef, useState } from "react"

import EditableTag from "./EditableTag"

import "./Hotkeys.css"

import { polyglotState } from "@/hooks/useLanguage"
import { duplicateHotkeysState, resetHotkey, updateHotkey } from "@/store/hotkeysState"
import { formatHotkey } from "@/utils/hotkey-labels"

const EditableTagGroup = ({ keys, record }) => {
  const duplicateHotkeys = useStore(duplicateHotkeysState)
  const { polyglot } = useStore(polyglotState)

  const [isEditing, setIsEditing] = useState(false)

  const groupRef = useRef(/** @type {HTMLDivElement | null} */ (null))

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (groupRef.current && !groupRef.current.contains(event.target)) {
        setIsEditing(false)
      }
    }

    document.addEventListener("mousedown", handleClickOutside)
    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
    }
  }, [])

  useEffect(() => {
    if (!isEditing) {
      const nonEmptyKeys = keys.filter((key) => key !== "")
      if (nonEmptyKeys.length !== keys.length) {
        updateHotkey(record.action, nonEmptyKeys)
      }
    }
  }, [isEditing, keys, record.action])

  const hasDuplicateKey = keys.some((key) => duplicateHotkeys.includes(key))

  return (
    <div ref={groupRef} className="hotkey-group">
      {isEditing ? (
        <Space wrap className="hotkey-editor" size={8}>
          {keys.map((key, keyIndex) => (
            <EditableTag
              key={`${record.action}-${key}`}
              editOnMount={key === ""}
              value={key}
              onChange={(newKey) => {
                const newKeys = [...keys]
                newKeys[keyIndex] = newKey
                updateHotkey(record.action, newKeys)
              }}
              onRemove={() => {
                const newKeys = keys.filter((_, filterIndex) => filterIndex !== keyIndex)
                updateHotkey(record.action, newKeys)
              }}
            />
          ))}
          <button
            aria-label={polyglot.t("hotkeys.add_key", { action: record.description })}
            className="hotkey-add"
            type="button"
            onClick={() => {
              const newKeys = [...keys, ""]
              updateHotkey(record.action, newKeys)
            }}
          >
            <IconPlus aria-hidden="true" />
          </button>
          <Button
            aria-label={polyglot.t("hotkeys.reset_action", { action: record.description })}
            className="settings-touch-target"
            icon={<IconRefresh aria-hidden="true" />}
            shape="circle"
            size="mini"
            onClick={() => resetHotkey(record.action)}
          />
        </Space>
      ) : (
        <button
          aria-label={polyglot.t("hotkeys.edit_keys", { action: record.description })}
          className={`hotkey-caps${hasDuplicateKey ? " is-duplicate" : ""}`}
          type="button"
          onClick={() => setIsEditing(true)}
        >
          {keys.length === 0 ? (
            <span className="hotkey-cap hotkey-cap--empty">{polyglot.t("hotkeys.not_set")}</span>
          ) : (
            keys.map((key) => (
              <kbd
                key={key}
                className={`hotkey-cap${duplicateHotkeys.includes(key) ? " is-duplicate" : ""}`}
              >
                {formatHotkey(key)}
              </kbd>
            ))
          )}
        </button>
      )}
    </div>
  )
}

export default EditableTagGroup
