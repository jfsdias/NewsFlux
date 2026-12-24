import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"

import usePhotoSlider from "@/hooks/usePhotoSlider"
import usePhotoSliderHistory from "@/hooks/usePhotoSliderHistory"
import returnToArticleImage from "@/utils/article-image-return"

const useReaderPhotoSlider = ({
  articleId,
  getVisibleAttachments,
  scrollContainerRef,
  setEnclosuresOpenState,
}) => {
  const {
    completePhotoSliderClose,
    isPhotoSliderCloseRequested,
    isPhotoSliderVisible,
    markPhotoSliderClosing,
    openPhotoSlider,
    photoSliderSessionId,
    requestPhotoSliderClose,
    resetPhotoSlider,
    selectedIndex,
    setSelectedIndex,
  } = usePhotoSlider()
  usePhotoSliderHistory({ isPhotoSliderVisible, photoSliderSessionId, requestPhotoSliderClose })

  const photoSliderSessionRef = useRef(null)
  const preparedPhotoSliderSessionRef = useRef(false)
  const previousPhotoSliderVisibleRef = useRef(false)
  const [hasOpenedPhotoSlider, setHasOpenedPhotoSlider] = useState(false)

  const capturePhotoSliderSession = useCallback(
    (index, { targetElement = null } = {}) => {
      const scrollElement = scrollContainerRef.current?.getScrollElement()
      if (!scrollElement) {
        return false
      }

      const openingTarget = targetElement?.isConnected ? targetElement : null
      photoSliderSessionRef.current = {
        articleId: articleId,
        currentIndex: index,
        hasViewedDifferentSlide: false,
        openingIndex: index,
        openingInstanceId: openingTarget?.dataset.articleImageInstance ?? null,
        openingScrollTop: scrollElement.scrollTop,
        openingTarget,
        openingViewportCenter: scrollElement.scrollTop + scrollElement.clientHeight / 2,
        pendingReturnIndex: null,
      }
      return true
    },
    [articleId, scrollContainerRef],
  )

  const togglePhotoSlider = useCallback(
    (index, source) => {
      preparedPhotoSliderSessionRef.current = capturePhotoSliderSession(index, source)
      setHasOpenedPhotoSlider(true)
      openPhotoSlider(index)
    },
    [capturePhotoSliderSession, openPhotoSlider],
  )

  const handlePhotoSliderView = ({ index }) => {
    const session = photoSliderSessionRef.current
    if (session) {
      session.currentIndex = index
      if (index !== session.openingIndex) {
        session.hasViewedDifferentSlide = true
      }
    }
    setSelectedIndex(index)
  }

  const handlePhotoSliderExiting = () => {
    const visibleAttachments = getVisibleAttachments()
    markPhotoSliderClosing()

    const session = photoSliderSessionRef.current
    if (!session || session.articleId !== articleId) {
      return
    }

    const index = session.currentIndex
    session.pendingReturnIndex = index

    const isAttachmentSlide = visibleAttachments.some(
      ({ galleryIndex }) => Number.isInteger(galleryIndex) && galleryIndex === index,
    )
    if (isAttachmentSlide) {
      setEnclosuresOpenState({ articleId: articleId, open: true })
    }
  }

  const handlePhotoSliderExited = () => {
    const session = photoSliderSessionRef.current
    const scrollElement = scrollContainerRef.current?.getScrollElement()

    if (
      !session ||
      session.pendingReturnIndex === null ||
      !scrollElement ||
      session.articleId !== articleId
    ) {
      return
    }

    const galleryIndex = session.pendingReturnIndex
    session.pendingReturnIndex = null
    const isCurrentSession = () => photoSliderSessionRef.current === session

    void returnToArticleImage({
      galleryIndex,
      hasViewedDifferentSlide: session.hasViewedDifferentSlide,
      isCurrent: isCurrentSession,
      openingIndex: session.openingIndex,
      openingInstanceId: session.openingInstanceId,
      openingScrollTop: session.openingScrollTop,
      openingTarget: session.openingTarget,
      openingViewportCenter: session.openingViewportCenter,
      scrollElement,
    }).then(() => {
      if (isCurrentSession()) {
        photoSliderSessionRef.current = null
      }
      return null
    })
  }

  useLayoutEffect(() => {
    return () => {
      photoSliderSessionRef.current = null
      preparedPhotoSliderSessionRef.current = false
      previousPhotoSliderVisibleRef.current = false
      resetPhotoSlider()
    }
  }, [articleId, resetPhotoSlider])

  useLayoutEffect(() => {
    const wasPhotoSliderVisible = previousPhotoSliderVisibleRef.current

    if (isPhotoSliderVisible && !wasPhotoSliderVisible) {
      if (!preparedPhotoSliderSessionRef.current) {
        capturePhotoSliderSession(selectedIndex)
      }
      preparedPhotoSliderSessionRef.current = false
    } else if (!isPhotoSliderVisible) {
      preparedPhotoSliderSessionRef.current = false
    }

    previousPhotoSliderVisibleRef.current = isPhotoSliderVisible
  }, [capturePhotoSliderSession, isPhotoSliderVisible, selectedIndex])

  useEffect(() => {
    if (isPhotoSliderVisible) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHasOpenedPhotoSlider(true)
    }
  }, [isPhotoSliderVisible])
  return {
    completePhotoSliderClose,
    handlePhotoSliderExited,
    handlePhotoSliderExiting,
    handlePhotoSliderView,
    hasOpenedPhotoSlider,
    isPhotoSliderCloseRequested,
    isPhotoSliderVisible,
    selectedIndex,
    togglePhotoSlider,
  }
}

export default useReaderPhotoSlider
