import { map } from "nanostores"

/** @type {readonly any[]} */
const EMPTY_CANDIDATES = Object.freeze([])

const defaultValue = () => ({
  status: "idle",
  requestKey: null,
  identityKey: null,
  sessionRevision: null,
  profile: null,
  profileFallback: false,
  candidates: EMPTY_CANDIDATES,
  model: null,
  thresholds: null,
})

export const storyCandidateState = map(defaultValue())

export const resetStoryCandidateState = () => storyCandidateState.set(defaultValue())

export const setStoryCandidatePending = ({ requestKey, identityKey, sessionRevision, profile }) =>
  storyCandidateState.set({
    status: "pending",
    requestKey,
    identityKey,
    sessionRevision,
    profile: profile ?? null,
    profileFallback: false,
    candidates: EMPTY_CANDIDATES,
    model: null,
    thresholds: null,
  })

export const setStoryCandidateReady = ({
  requestKey,
  identityKey,
  sessionRevision,
  profile,
  candidates,
  model,
  responseProfile,
  thresholds,
  profileFallback,
}) =>
  storyCandidateState.set({
    status: "ready",
    requestKey,
    identityKey,
    sessionRevision,
    profile: responseProfile ?? profile ?? null,
    profileFallback: profileFallback === true,
    candidates,
    model,
    thresholds: thresholds ?? null,
  })

export const setStoryCandidateFailed = ({ requestKey, identityKey, sessionRevision, profile }) =>
  storyCandidateState.set({
    status: "failed",
    requestKey,
    identityKey,
    sessionRevision,
    profile: profile ?? null,
    profileFallback: false,
    candidates: EMPTY_CANDIDATES,
    model: null,
    thresholds: null,
  })
