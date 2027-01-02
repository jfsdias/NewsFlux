import {
  Button,
  Form,
  Input,
  Message,
  Select,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "@arco-design/web-react"
import { IconEdit, IconQuestionCircle, IconRefresh } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { atom, computed } from "nanostores"
import { Fragment, useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"

import FeedRowActions from "./FeedRowActions"

import { refreshAllFeed, updateFeed } from "@/apis"
import AccessibleModal from "@/components/ui/AccessibleModal"
import CustomLink from "@/components/ui/CustomLink"
import CustomTooltip from "@/components/ui/CustomTooltip"
import EditFeedModal from "@/components/ui/EditFeedModal"
import TimeLabel from "@/components/ui/TimeLabel"
import useAppData from "@/hooks/useAppData"
import {
  handleBulkFeedRefresh,
  handleFeedRefresh,
  useFeedOperations,
} from "@/hooks/useFeedOperations"
import { polyglotState } from "@/hooks/useLanguage"
import useRefreshCounts from "@/hooks/useRefreshCounts"
import useSettingsPanes from "@/hooks/useSettingsPanes"
import { invalidateArticleList } from "@/store/contentState"
import { dataState, setFeedsData } from "@/store/dataState"
import { settingsState } from "@/store/settingsState"
import formatCategoryDisplayName from "@/utils/category-display-name"
import {
  feedCheckAge,
  feedCheckTime,
  providerErrorStatus,
  summarizeFeedHealth,
} from "@/utils/feed-health"
import filterFeedsByQuery from "@/utils/feed-search"
import { FEED_TABLE_COMPONENTS } from "@/utils/feed-table-roles"
import createSetter from "@/utils/nanostores"
import { isSavedLinksHolder } from "@/utils/saved-links"
import sleep from "@/utils/time"
import "./FeedList.css"

const filterStringState = atom("")
const setFilterString = createSetter(filterStringState)

const filterTypeState = atom("title")
const setFilterType = createSetter(filterTypeState)

// The holder of saved links is paused by design: it does not count as off.
const isOff = (feed) => feed.disabled === true && !isSavedLinksHolder(feed)

const filteredFeedsState = computed(
  [dataState, filterStringState, filterTypeState],
  (data, filterString, filterType) => {
    const { feedsData } = data
    const sortedFeeds = [...feedsData]
      .toSorted((a, b) => {
        return Number(isOff(a)) - Number(isOff(b))
      })
      .toSorted((a, b) => b.parsing_error_count - a.parsing_error_count)

    return filterFeedsByQuery(sortedFeeds, filterString, filterType)
  },
)

const tableDataState = computed(filteredFeedsState, (filteredFeeds) => {
  return filteredFeeds.map((feed) => ({
    category: feed.category,
    checked_at: feed.checked_at,
    crawler: feed.crawler,
    disabled: feed.disabled,
    feed_url: feed.feed_url,
    hidden: feed.hide_globally,
    blocklist_rules: feed.blocklist_rules,
    keeplist_rules: feed.keeplist_rules,
    key: feed.id,
    parsing_error_count: feed.parsing_error_count,
    site_url: feed.site_url,
    title: feed.title,
  }))
})

const RefreshModal = ({ visible, setVisible }) => {
  const { polyglot } = useStore(polyglotState)
  const filteredFeeds = useStore(filteredFeedsState)
  const { refreshFeedData } = useAppData()

  const { refreshSingleFeed } = useFeedOperations(false)

  const refreshAllFeeds = async () => {
    setVisible(false)
    await handleFeedRefresh(refreshAllFeed, refreshFeedData, true, false)
  }

  const refreshErrorFeeds = async () => {
    setVisible(false)
    const feedsWithErrors = filteredFeeds.filter((feed) => feed.parsing_error_count > 0)
    const messageId = "bulk-refresh-error-feeds"
    const closeLoadingMessage = Message.loading({
      id: messageId,
      duration: 0,
      content: polyglot.t("feed_table.bulk_refresh_error_feeds_message"),
    })

    const result = await handleBulkFeedRefresh({
      feeds: feedsWithErrors,
      refreshSingleFeed,
      refreshFeedData,
      waitBetweenRequests: () => sleep(500),
    })

    if (result.status === "stale-session") {
      closeLoadingMessage()
      return
    }

    if (result.status === "metadata-reload-failure") {
      Message.error({
        id: messageId,
        content: polyglot.t("feed_table.refresh_error"),
      })
      return
    }

    Message.success({
      id: messageId,
      content: polyglot.t("feed_table.bulk_refresh_error_feeds_result", {
        success: result.successCount,
        failure: result.failureCount,
      }),
    })
  }

  const closeModal = () => setVisible(false)
  const modalTitle = polyglot.t("feed_table.refresh_feeds_title")

  return (
    <>
      <CustomTooltip mini content={polyglot.t("feed_table.refresh_feeds_tooltip")}>
        <Button
          aria-expanded={visible}
          aria-haspopup="dialog"
          aria-label={polyglot.t("feed_table.refresh_feeds_tooltip")}
          className="feed-touch-target"
          icon={<IconRefresh aria-hidden="true" />}
          shape="circle"
          size="small"
          onClick={() => setVisible(true)}
        />
      </CustomTooltip>
      <AccessibleModal
        className="edit-modal"
        closeLabel={polyglot.t("actions.close_dialog", { name: modalTitle })}
        title={modalTitle}
        visible={visible}
        footer={[
          <Button key="cancel" onClick={closeModal}>
            {polyglot.t("feed_table.refresh_feeds_cancel")}
          </Button>,
          <Button key="error" type="outline" onClick={refreshErrorFeeds}>
            {polyglot.t("feed_table.refresh_feeds_error")}
          </Button>,
          <Button key="all" type="primary" onClick={refreshAllFeeds}>
            {polyglot.t("feed_table.refresh_feeds_all")}
          </Button>,
        ]}
        onCancel={closeModal}
      >
        <p>{polyglot.t("feed_table.refresh_feeds_description")}</p>
      </AccessibleModal>
    </>
  )
}

const isFeedEffectivelyHidden = (feed) =>
  Boolean((feed.hide_globally ?? feed.hidden) || feed.category?.hide_globally)

const BulkOperationsModal = ({ visible, setVisible, selectedFeeds, onComplete }) => {
  const { polyglot } = useStore(polyglotState)
  const { categoriesData } = useStore(dataState, { keys: ["categoriesData"] })
  const refreshCounts = useRefreshCounts()

  const [operationType, setOperationType] = useState("")
  const [newCategoryId, setNewCategoryId] = useState("")
  const [newStatus, setNewStatus] = useState("")
  const [loading, setLoading] = useState(false)
  const modalTitle = polyglot.t("feed_table.bulk_operations_title")

  const handleBulkOperation = async () => {
    if (!operationType) {
      return
    }

    setLoading(true)
    try {
      let updateData = null

      if (operationType === "category" && newCategoryId) {
        updateData = { categoryId: Number(newCategoryId) }
      } else if (operationType === "status" && newStatus) {
        const statusUpdateMap = {
          hide: { hidden: true },
          show: { hidden: false },
          disable: { disabled: true },
          enable: { disabled: false },
        }
        updateData = statusUpdateMap[newStatus]
      }

      if (!updateData) {
        return
      }

      const nextCategory = categoriesData.find((category) => category.id === updateData.categoryId)
      const visibilityChanged = selectedFeeds.some((feed) => {
        const nextFeedHidden = updateData.hidden ?? feed.hide_globally ?? feed.hidden
        const nextCategoryHidden = (nextCategory ?? feed.category)?.hide_globally
        return Boolean(nextFeedHidden || nextCategoryHidden) !== isFeedEffectivelyHidden(feed)
      })

      const updatedFeeds = await Promise.all(
        selectedFeeds.map(async (feed) => {
          const data = await updateFeed(feed.key, updateData)
          return { ...feed, ...data }
        }),
      )

      setFeedsData((feeds) =>
        feeds.map((feed) => {
          const updatedFeed = updatedFeeds.find((f) => f.id === feed.id)
          return updatedFeed || feed
        }),
      )

      if (visibilityChanged) {
        invalidateArticleList()
      }

      Message.success(polyglot.t("feed_table.bulk_operation_success"))
      onComplete()
      setVisible(false)

      if (visibilityChanged) {
        await refreshCounts({ force: true })
      }
    } catch (error) {
      console.error("Failed to bulk update feeds:", error)
      Message.error(polyglot.t("feed_table.bulk_operation_error"))
    } finally {
      setLoading(false)
    }
  }

  const resetForm = () => {
    setOperationType("")
    setNewCategoryId("")
    setNewStatus("")
    setLoading(false)
  }

  const handleCancel = () => {
    setVisible(false)
    resetForm()
  }

  return (
    <AccessibleModal
      className="edit-modal"
      closeLabel={polyglot.t("actions.close_dialog", { name: modalTitle })}
      confirmLoading={loading}
      fallbackFocusSelector=".feed-table-action-bar .search-input input"
      title={modalTitle}
      visible={visible}
      onCancel={handleCancel}
      onOk={handleBulkOperation}
    >
      <div style={{ marginBottom: 16 }}>
        <p>{polyglot.t("feed_table.bulk_operations_selected", { count: selectedFeeds.length })}</p>
      </div>

      <Form.Item label={polyglot.t("feed_table.bulk_operations_type")}>
        <Select
          value={operationType}
          onChange={(value) => {
            setOperationType(value)
            setNewCategoryId("")
            setNewStatus("")
          }}
        >
          <Select.Option value="category">
            {polyglot.t("feed_table.bulk_operations_change_category")}
          </Select.Option>
          <Select.Option value="status">
            {polyglot.t("feed_table.bulk_operations_change_status")}
          </Select.Option>
        </Select>
      </Form.Item>

      {operationType === "category" && (
        <Form.Item label={polyglot.t("feed_table.bulk_operations_new_category")}>
          <Select
            placeholder={polyglot.t("feed_table.bulk_operations_select_category")}
            value={newCategoryId}
            onChange={setNewCategoryId}
          >
            {categoriesData.map((category) => (
              <Select.Option key={category.id} value={category.id}>
                {formatCategoryDisplayName(category)}
              </Select.Option>
            ))}
          </Select>
        </Form.Item>
      )}

      {operationType === "status" && (
        <Form.Item label={polyglot.t("feed_table.bulk_operations_new_status")}>
          <Select
            placeholder={polyglot.t("feed_table.bulk_operations_select_status")}
            value={newStatus}
            onChange={setNewStatus}
          >
            <Select.Option value="hide">
              {polyglot.t("feed_table.bulk_operations_hide")}
            </Select.Option>
            <Select.Option value="show">
              {polyglot.t("feed_table.bulk_operations_show")}
            </Select.Option>
            <Select.Option value="disable">
              {polyglot.t("feed_table.bulk_operations_disable")}
            </Select.Option>
            <Select.Option value="enable">
              {polyglot.t("feed_table.bulk_operations_enable")}
            </Select.Option>
          </Select>
        </Form.Item>
      )}
    </AccessibleModal>
  )
}

const BulkUpdateModal = ({ visible, setVisible }) => {
  const { polyglot } = useStore(polyglotState)
  const filteredFeeds = useStore(filteredFeedsState)

  const [newHost, setNewHost] = useState("")
  const modalTitle = polyglot.t("feed_table.modal_bulk_update_title")

  const bulkUpdateFeedHosts = async () => {
    try {
      const updatedFeeds = await Promise.all(
        filteredFeeds.map(async (feed) => {
          const oldHost = new URL(feed.feed_url).hostname
          if (oldHost === newHost) {
            return feed
          }

          const newURL = feed.feed_url.replace(oldHost, newHost)
          const data = await updateFeed(feed.id, { feedUrl: newURL })
          return { ...feed, ...data }
        }),
      )

      setFeedsData((feeds) =>
        feeds.map((feed) => {
          const updatedFeed = updatedFeeds.find((f) => f.id === feed.id)
          return updatedFeed || feed
        }),
      )

      Message.success(polyglot.t("feed_table.bulk_update_success"))
      setVisible(false)
    } catch (error) {
      console.error("Failed to bulk update feeds:", error)
      Message.error(polyglot.t("feed_table.bulk_update_error"))
    }
  }

  return (
    <AccessibleModal
      className="edit-modal"
      closeLabel={polyglot.t("actions.close_dialog", { name: modalTitle })}
      title={modalTitle}
      visible={visible}
      onOk={bulkUpdateFeedHosts}
      onCancel={() => {
        setVisible(false)
        setNewHost("")
      }}
    >
      <Input
        placeholder="rsshub.app"
        value={newHost}
        prefix={
          <Tooltip content={polyglot.t("feed_table.modal_bulk_update_description")}>
            <IconQuestionCircle />
          </Tooltip>
        }
        onChange={(value) => setNewHost(value)}
      />
    </AccessibleModal>
  )
}

const FeedList = () => {
  const { catalog: catalogLoadState } = useStore(dataState, { keys: ["loadState"] }).loadState
  const { showDetailedRelativeTime } = useStore(settingsState, {
    keys: ["showDetailedRelativeTime"],
  })
  const { feedsData } = useStore(dataState, { keys: ["feedsData"] })
  const health = summarizeFeedHealth(feedsData)
  const filterType = useStore(filterTypeState)
  const tableData = useStore(tableDataState)
  const { polyglot } = useStore(polyglotState)
  const { isPaged } = useSettingsPanes()
  const tooltipLines = polyglot.t("search.tooltip").split("\n")

  const [bulkUpdateModalVisible, setBulkUpdateModalVisible] = useState(false)
  const [bulkOperationsModalVisible, setBulkOperationsModalVisible] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const [refreshModalVisible, setRefreshModalVisible] = useState(false)
  const [editFeedModalVisible, setEditFeedModalVisible] = useState(false)
  const [feedForm] = Form.useForm()
  const [selectedFeed, setSelectedFeed] = useState(null)
  const [selectedRowKeys, setSelectedRowKeys] = useState([])

  const { refreshSingleFeed, handleDeleteFeed } = useFeedOperations(false)

  const navigate = useNavigate()

  useEffect(() => {
    setFilterString("")
  }, [])

  const getSelectedFeeds = () => tableData.filter((feed) => selectedRowKeys.includes(feed.key))

  const handleBulkOperationsComplete = () => {
    setSelectedRowKeys([])
  }

  const handleSelectFeed = (feed) => {
    setSelectedFeed(feed)
    setEditFeedModalVisible(true)
    feedForm.setFieldsValue({
      categoryId: feed.category.id,
      title: feed.title,
      siteUrl: feed.site_url,
      feedUrl: feed.feed_url,
      hidden: feed.hidden,
      disabled: feed.disabled,
      crawler: feed.crawler,
      blocklistRules: feed.blocklist_rules ?? "",
      keeplistRules: feed.keeplist_rules ?? "",
    })
  }

  const allColumns = [
    {
      title: polyglot.t("feed_table.table_title"),
      className: "feed-col-name",
      dataIndex: "title",
      sorter: (a, b) => a.title.localeCompare(b.title, "en"),
      render: (title, feed) => {
        const { parsing_error_count: errorCount, key } = feed
        // The holder of saved links is disabled on purpose; the table never marks it paused.
        const disabled = isOff(feed)

        const errorStatus = providerErrorStatus(feed)
        let displayText = title
        if (errorStatus === "errors") {
          displayText = `⚠️ ${title}`
        } else if (disabled) {
          displayText = `🚫 ${title}`
        }

        const tooltipContent = (
          <div>
            {title}
            {errorStatus === "errors" && (
              <>
                <br />
                ⚠️ Parsing error count: {errorCount}
              </>
            )}
          </div>
        )

        return (
          <div>
            <CustomTooltip mini content={tooltipContent}>
              <CustomLink text={displayText} url={`/feed/${key}`} />
            </CustomTooltip>
            <span className="feed-health-row-labels">
              {[
                errorStatus !== "none" &&
                  polyglot.t(`feed_table.health_${errorStatus}`, { smart_count: 1 }),
                disabled && polyglot.t("feed_table.health_disabled", { smart_count: 1 }),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        )
      },
    },

    {
      title: polyglot.t("feed_table.table_url"),
      className: "feed-col-url",
      dataIndex: "feed_url",
      sorter: (a, b) => a.feed_url.localeCompare(b.feed_url, "en"),
      render: (feedUrl) => (
        <Typography.Ellipsis showTooltip expandable={false}>
          {feedUrl}
        </Typography.Ellipsis>
      ),
    },

    {
      title: polyglot.t("feed_table.table_category"),
      className: "feed-col-folder",
      dataIndex: "category.title",
      sorter: (a, b) => a.category.title.localeCompare(b.category.title, "en"),
      render: (category, feed) => (
        <Tag
          size="small"
          style={{ cursor: "pointer" }}
          onClick={() => navigate(`/category/${feed.category.id}`)}
        >
          {formatCategoryDisplayName(feed.category)}
        </Tag>
      ),
    },

    {
      title: polyglot.t("feed_table.table_checked_at"),
      className: "feed-col-checked",
      dataIndex: "checked_at",
      sorter: (a, b) => (feedCheckTime(a) ?? 0) - (feedCheckTime(b) ?? 0),
      render: (checkedAt, feed) => (
        <div>
          <span>{polyglot.t(`feed_table.health_${feedCheckAge(feed)}`, { smart_count: 1 })}</span>
          {feedCheckTime(feed) !== null && (
            <span className="feed-health-row-labels">
              <TimeLabel detailed={showDetailedRelativeTime} value={checkedAt} />
            </span>
          )}
        </div>
      ),
    },

    {
      title: polyglot.t("feed_table.table_actions"),
      className: "feed-col-actions",
      dataIndex: "op",
      fixed: "right",
      width: 100,
      render: (_, record) => (
        <FeedRowActions
          polyglot={polyglot}
          record={record}
          onDelete={handleDeleteFeed}
          onEdit={handleSelectFeed}
          onRefresh={refreshSingleFeed}
        />
      ),
    },
  ]

  // Beside the list of categories there is no room for the address: cut to a few letters it took it
  // from the names. "Edit" shows it whole.
  const columns = isPaged
    ? allColumns.filter(({ dataIndex }) => dataIndex !== "feed_url")
    : allColumns

  const pagination = {
    showJumper: true,
    showTotal: true,
    total: tableData.length,
    pageSize: 15,
    current: currentPage,
    sizeCanChange: false,
  }

  const handleTableChange = (newPagination) => {
    setCurrentPage(newPagination.current)
  }

  return (
    <div className="feed-list">
      {catalogLoadState.hasSnapshot && (
        <section aria-labelledby="feed-health-title" className="feed-health-dashboard">
          <h2 id="feed-health-title">{polyglot.t("feed_table.health_title")}</h2>
          <p>{polyglot.t("feed_table.health_description")}</p>
          {catalogLoadState.error && <p>{polyglot.t("feed_table.health_snapshot_stale")}</p>}
          <dl>
            {["total", "errors", "errorUnknown", "disabled", "recent", "old", "unknown"].map(
              (key) => (
                <div key={key}>
                  <dt>{polyglot.t(`feed_table.health_${key}`, { smart_count: health[key] })}</dt>
                  <dd>{health[key]}</dd>
                </div>
              ),
            )}
          </dl>
        </section>
      )}
      <div className="feed-table-action-bar">
        <div className="feed-search-container">
          <Input.Search
            allowClear
            className="search-input"
            placeholder={polyglot.t("search.placeholder")}
            addBefore={
              <Select
                style={{ width: "auto" }}
                value={filterType}
                triggerProps={{
                  autoAlignPopupWidth: false,
                  autoAlignPopupMinWidth: true,
                  position: "bl",
                }}
                onChange={setFilterType}
              >
                <Select.Option value="title">{polyglot.t("search.type_title")}</Select.Option>
                <Select.Option value="feed_url">{polyglot.t("search.type_feed_url")}</Select.Option>
                <Select.Option value="site_url">{polyglot.t("search.type_site_url")}</Select.Option>
              </Select>
            }
            prefix={
              <Tooltip
                mini
                position="bottom"
                trigger={["hover", "focus", "click"]}
                content={
                  <div>
                    {tooltipLines.map((line, index) => (
                      <Fragment key={`line-${index}-${line.length}`}>
                        {line}
                        {index < tooltipLines.length - 1 && <br />}
                      </Fragment>
                    ))}
                  </div>
                }
              >
                <Button
                  aria-label={polyglot.t("search.syntax_help")}
                  className="feed-search-syntax-help"
                  icon={<IconQuestionCircle aria-hidden="true" />}
                  shape="circle"
                  size="mini"
                  type="text"
                />
              </Tooltip>
            }
            onChange={setFilterString}
          />
        </div>
        <div className="button-group">
          <CustomTooltip mini content={polyglot.t("feed_table.bulk_operations_tooltip")}>
            <Button
              aria-expanded={bulkOperationsModalVisible}
              aria-haspopup="dialog"
              className="feed-touch-target"
              disabled={selectedRowKeys.length === 0}
              size="small"
              type={selectedRowKeys.length > 0 ? "primary" : "default"}
              onClick={() => setBulkOperationsModalVisible(true)}
            >
              {polyglot.t("feed_table.bulk_operations")}
              {selectedRowKeys.length > 0 && ` (${selectedRowKeys.length})`}
            </Button>
          </CustomTooltip>
          <CustomTooltip mini content={polyglot.t("feed_table.table_feed_bulk_update_tooltip")}>
            <Button
              aria-expanded={bulkUpdateModalVisible}
              aria-haspopup="dialog"
              aria-label={polyglot.t("feed_table.table_feed_bulk_update_tooltip")}
              className="feed-touch-target"
              icon={<IconEdit aria-hidden="true" />}
              shape="circle"
              size="small"
              onClick={() => setBulkUpdateModalVisible(true)}
            />
          </CustomTooltip>
          <BulkOperationsModal
            selectedFeeds={getSelectedFeeds()}
            setVisible={setBulkOperationsModalVisible}
            visible={bulkOperationsModalVisible}
            onComplete={handleBulkOperationsComplete}
          />
          <BulkUpdateModal
            setVisible={setBulkUpdateModalVisible}
            visible={bulkUpdateModalVisible}
          />
          <RefreshModal setVisible={setRefreshModalVisible} visible={refreshModalVisible} />
        </div>
      </div>
      <Table
        borderCell={true}
        className="feed-table"
        columns={columns}
        components={FEED_TABLE_COMPONENTS}
        data={tableData}
        loading={!catalogLoadState.hasSnapshot && !catalogLoadState.error}
        pagination={pagination}
        scroll={{ x: true }}
        size="small"
        renderPagination={(paginationNode) => (
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              marginTop: 10,
            }}
          >
            {paginationNode}
          </div>
        )}
        rowSelection={{
          type: "checkbox",
          selectedRowKeys,
          onChange: setSelectedRowKeys,
          checkCrossPage: true,
        }}
        onChange={handleTableChange}
      />
      {selectedFeed && (
        <EditFeedModal
          fallbackFocusSelector={`.settings-modal [data-feed-edit-id="${selectedFeed.key}"], .feed-table-action-bar .search-input input`}
          feedForm={feedForm}
          selectedFeed={selectedFeed}
          setVisible={setEditFeedModalVisible}
          visible={editFeedModalVisible}
        />
      )}
    </div>
  )
}

export default FeedList
