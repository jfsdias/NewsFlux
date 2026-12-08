import EditCategoryModal from "@/components/ui/EditCategoryModal"
import EditFeedModal from "@/components/ui/EditFeedModal"

// Edit dialogs opened by the source actions (see useSourceActions).
const SourceActionModals = ({
  categoryForm,
  categoryModalVisible,
  containerSelector,
  feedForm,
  feedModalVisible,
  focusFeedUrl,
  selectedCategory,
  selectedFeed,
  setCategoryModalVisible,
  setFeedModalVisible,
}) => (
  <>
    {selectedCategory && (
      <EditCategoryModal
        categoryForm={categoryForm}
        fallbackFocusSelector={`${containerSelector} [data-category-edit-id="${selectedCategory.id}"], .sidebar-profile-trigger`}
        selectedCategory={selectedCategory}
        setVisible={setCategoryModalVisible}
        useNotification={true}
        visible={categoryModalVisible}
      />
    )}

    {selectedFeed && (
      <EditFeedModal
        fallbackFocusSelector={`${containerSelector} [data-feed-edit-id="${selectedFeed.id}"], .sidebar-profile-trigger`}
        feedForm={feedForm}
        focusFeedUrl={focusFeedUrl}
        selectedFeed={selectedFeed}
        setVisible={setFeedModalVisible}
        useNotification={true}
        visible={feedModalVisible}
      />
    )}
  </>
)

export default SourceActionModals
