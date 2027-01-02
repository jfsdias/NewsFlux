import { Button, Form, Input } from "@arco-design/web-react"
import { IconDelete, IconPlus, IconRight } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useState } from "react"

import SettingSection from "./SettingSection"

import EditCategoryModal from "@/components/ui/EditCategoryModal"
import useCategoryOperations from "@/hooks/useCategoryOperations"
import { polyglotState } from "@/hooks/useLanguage"
import { categoriesState } from "@/store/dataState"
import formatCategoryDisplayName from "@/utils/category-display-name"
import "./CategoryList.css"

const CategoryList = () => {
  const categories = useStore(categoriesState)
  const { polyglot } = useStore(polyglotState)
  const addCategoryLabel = polyglot.t("category_list.add_category")

  const [categoryForm] = Form.useForm()
  const [categoryModalVisible, setCategoryModalVisible] = useState(false)
  const [inputAddValue, setInputAddValue] = useState("")
  const [selectedCategory, setSelectedCategory] = useState(/** @type {Object} */ ({}))
  const [showAddInput, setShowAddInput] = useState(false)

  const { addNewCategory, handleDeleteCategory } = useCategoryOperations(false)

  const handleAddNewCategory = async () => {
    await addNewCategory(inputAddValue)
    setInputAddValue("")
    setShowAddInput(false)
  }

  const handleSelectCategory = (category) => {
    setSelectedCategory(category)
    setCategoryModalVisible(true)
    categoryForm.setFieldsValue({ title: category.title })
  }

  return (
    <>
      <SettingSection title={polyglot.t("settings.categories")}>
        {categories.map((category) => {
          const displayName = formatCategoryDisplayName(category)
          return (
            <div key={category.id} className="setting-row category-row">
              <button
                aria-expanded={categoryModalVisible && selectedCategory.id === category.id}
                aria-haspopup="dialog"
                className="category-edit-button"
                data-category-edit-id={category.id}
                type="button"
                onClick={() => handleSelectCategory(category)}
              >
                <span className="category-name">{displayName}</span>
                {typeof category.feedCount === "number" && (
                  <span className="category-meta">
                    {polyglot.t("category_list.source_count", { smart_count: category.feedCount })}
                  </span>
                )}
                <IconRight aria-hidden="true" className="category-chevron" />
              </button>
              {category.feedCount === 0 && (
                <Button
                  aria-label={polyglot.t("category_list.delete_category", { title: displayName })}
                  className="settings-touch-target category-delete"
                  icon={<IconDelete aria-hidden="true" />}
                  shape="circle"
                  status="danger"
                  type="text"
                  onClick={async () => {
                    await handleDeleteCategory(category, false)
                  }}
                />
              )}
            </div>
          )
        })}
        {showAddInput ? (
          <div className="setting-row category-row">
            <Input
              autoFocus
              aria-label={addCategoryLabel}
              className="input-style"
              value={inputAddValue}
              onBlur={handleAddNewCategory}
              onChange={setInputAddValue}
              onPressEnter={handleAddNewCategory}
            />
          </div>
        ) : (
          <div className="setting-row category-row">
            <button
              className="add-category-button"
              type="button"
              onClick={() => setShowAddInput(true)}
            >
              <IconPlus aria-hidden="true" />
              {addCategoryLabel}
            </button>
          </div>
        )}
      </SettingSection>
      {selectedCategory && (
        <EditCategoryModal
          categoryForm={categoryForm}
          fallbackFocusSelector={`.settings-modal [data-category-edit-id="${selectedCategory.id}"], .settings-modal [data-settings-tab-key][aria-current="page"], .sidebar-profile-trigger`}
          selectedCategory={selectedCategory}
          setVisible={setCategoryModalVisible}
          useNotification={false}
          visible={categoryModalVisible}
        />
      )}
    </>
  )
}

export default CategoryList
