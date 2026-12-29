import { IconSearch } from "@arco-design/web-react/icon"

import { ActiveButton } from "./ListHeaderControls.jsx"
import { SearchModal } from "./ListSearch.jsx"

import HomeHeader from "@/components/Home/HomeHeader"
import UndoSlot from "@/components/ui/UndoSlot"
import { setActiveContent } from "@/store/contentState"

const HomeListHeader = ({
  closeSearchModal,
  entryListRef,
  filterDate,
  filterString,
  handleConfirmSearch,
  handleModalInputChange,
  homeRefresh,
  infoId,
  modalInputValue,
  openSearchModal,
  polyglot,
  searchLabel,
  searchModalVisible,
}) => {
  // eslint-disable-next-line react-compiler/react-compiler -- Not compiled before the split either: measured, and not worth its size (roadmap, 2026-12-23).
  "use no memo"

  return (
    <div className="search-and-sort-bar search-and-sort-bar-home search-and-sort-bar-home-header">
      <HomeHeader
        polyglot={polyglot}
        refresh={homeRefresh}
        search={
          <>
            <UndoSlot plain />
            <ActiveButton
              plain
              active={!!filterString}
              expanded={searchModalVisible}
              icon={<IconSearch aria-hidden="true" />}
              tooltip={searchLabel}
              onClick={openSearchModal}
            />
          </>
        }
      />
      <SearchModal
        filterDate={filterDate}
        source="home"
        sourceId={infoId}
        value={modalInputValue}
        visible={searchModalVisible}
        onCancel={closeSearchModal}
        onChange={handleModalInputChange}
        onConfirm={handleConfirmSearch}
        onOpenView={() => {
          setActiveContent(null)
          entryListRef.current?.getScrollElement()?.scroll({ top: 0 })
        }}
      />
    </div>
  )
}

export default HomeListHeader
