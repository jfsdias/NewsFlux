import { Component } from "react"

import { announcePageScroll } from "@/utils/page-scroll"

/**
 * @typedef {{ getScroller: () => HTMLElement | null, isSplit: boolean, storyId?: number }} Props
 * @typedef {{ element?: HTMLElement, offset: number, top: number, width: number }} Snapshot
 */

const STORIES = "[data-entry-id]"

const topWithin = (scroller, element) =>
  element.getBoundingClientRect().top - scroller.getBoundingClientRect().top

const isShown = (scroller, element) => {
  const { height } = element.getBoundingClientRect()
  const top = topWithin(scroller, element)
  return height > 0 && top + height > 0 && top < scroller.clientHeight
}

/**
 * Keeps the place in a page that goes from two columns to one when a story opens beside it, and
 * back when it closes: the story that was tapped stays where it was, and closing it without having
 * scrolled the page returns to the exact place it was opened from. It renders nothing.
 *
 * A class because getSnapshotBeforeUpdate is the one place that reads the page as it was before the
 * layout changes; hooks only see it afterwards.
 *
 * @extends {Component<Props, {}, Snapshot | null>}
 */
class SplitScrollKeeper extends Component {
  /**
   * Where the page was before a story opened, and where opening it left it.
   *
   * @type {{ settledTop: number, top: number, width: number } | null}
   */
  origin = null

  /**
   * @param {Props} previousProps
   * @returns {Snapshot | null}
   */
  getSnapshotBeforeUpdate({ isSplit, storyId }) {
    if (isSplit === this.props.isSplit) {
      return null
    }
    const scroller = this.props.getScroller()
    if (!scroller) {
      return null
    }
    // Opening: the new story. Closing: the one that was open.
    const id = String(this.props.storyId ?? storyId ?? "")
    const stories = /** @type {HTMLElement[]} */ ([...scroller.querySelectorAll(STORIES)])
    const shown = stories.filter((story) => isShown(scroller, story))
    const element = shown.find((story) => story.dataset.entryId === id) ?? shown[0]
    return {
      element,
      offset: element ? topWithin(scroller, element) : 0,
      top: scroller.scrollTop,
      width: scroller.clientWidth,
    }
  }

  /**
   * @param {Props} _previousProps
   * @param {{}} _previousState
   * @param {Snapshot | null} before
   */
  componentDidUpdate(_previousProps, _previousState, before) {
    const scroller = this.props.getScroller()
    if (!before || !scroller) {
      return
    }
    const { origin } = this
    this.origin = null
    announcePageScroll(scroller)
    if (
      !this.props.isSplit &&
      origin &&
      origin.settledTop === before.top &&
      origin.width === scroller.clientWidth
    ) {
      scroller.scrollTop = origin.top
      return
    }
    if (before.element?.isConnected) {
      scroller.scrollTop += topWithin(scroller, before.element) - before.offset
    }
    if (this.props.isSplit) {
      this.origin = { settledTop: scroller.scrollTop, top: before.top, width: before.width }
    }
  }

  render() {
    return null
  }
}

export default SplitScrollKeeper
