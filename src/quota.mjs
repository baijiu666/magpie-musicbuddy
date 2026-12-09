import { FREE_PLAN_NAME } from "./manifest.mjs"
import { readReferralOverview } from "./invite.mjs"
import { ENDPOINTS, requestJson } from "./http.mjs"

const CREDIT_UNIT = "积分"
const PLAN_TRANSACTION_TYPES = ["SVIP", "POINT_PACKAGE"]
const PLAN_NAME_CACHE = new Map()
const INVITE_WINDOW_NAME = "邀请"
const INVITE_SUMMARY_TTL_MS = 60_000
const INVITE_SUMMARY_CACHE = new Map()

export function clearInviteSummaryCache() {
  INVITE_SUMMARY_CACHE.clear()
}

function asArray(value) {
  return Array.isArray(value) ? value : []
}

function creditText(value) {
  return String(Number(value) || 0)
}

function numericText(value) {
  return (Number(value) || 0).toLocaleString("en-US")
}

async function readInviteState({ token, signal, fetchImpl }) {
  const cached = INVITE_SUMMARY_CACHE.get(token)
  if (cached && Date.now() - cached.readAt < INVITE_SUMMARY_TTL_MS) return cached.state
  try {
    const state = await readReferralOverview({ token, signal, fetchImpl })
    INVITE_SUMMARY_CACHE.set(token, { readAt: Date.now(), state })
    return state
  } catch {
    return null
  }
}

function inviteWindowOf(state) {
  if (!state || state.open !== true || !state.campaignPresent) return null
  if (!state.invitedCountPresent || !state.inviteLimitPresent || !(state.inviteLimit > 0)) return null
  return { name: INVITE_WINDOW_NAME, display: `${state.invitedCount} / ${state.inviteLimit}`, aside: true }
}

export function pointsWindows(points, expirations, invite) {
  const available = Number(points?.availablePoints) || 0
  const frozen = Number(points?.frozenPoints) || 0
  const windows = [
    { name: "积分", display: numericText(available) },
  ]
  if (frozen > 0) {
    windows.push({ name: "冻结", display: numericText(frozen) })
  }
  const expiring = Number(expirations?.totalExpiringPoints) || 0
  if (expiring > 0) {
    const days = Number(expirations?.windowDays) || 0
    windows.push({
      name: "即将过期",
      aside: true,
      display: `${days ? `${days} 天内过期` : "即将过期"} ${creditText(expiring)} ${CREDIT_UNIT}`,
    })
  }
  const inviteWindow = inviteWindowOf(invite)
  if (inviteWindow) windows.push(inviteWindow)
  return windows
}

export async function resolvePlanName({ token, productId, signal, fetchImpl = fetch } = {}) {
  const id = String(productId ?? "").trim()
  if (!id || id === "null" || id === "undefined") return FREE_PLAN_NAME
  if (PLAN_NAME_CACHE.has(id)) return PLAN_NAME_CACHE.get(id)
  let answered = false
  for (const transactionType of PLAN_TRANSACTION_TYPES) {
    let payload
    try {
      payload = await requestJson(ENDPOINTS.productsList, { token, query: { transactionType }, signal, fetchImpl })
      answered = true
    } catch {
      continue
    }
    const active = asArray(payload?.data).find((product) => product?.currentlyInUse === true)
    const name = String(active?.productName ?? "").trim()
    if (name) {
      PLAN_NAME_CACHE.set(id, name)
      return name
    }
  }
  if (!answered) return undefined
  PLAN_NAME_CACHE.set(id, FREE_PLAN_NAME)
  return FREE_PLAN_NAME
}

export async function readUsage({ token, signal, fetchImpl = fetch, prefetchedAccount, includeInvite = false } = {}) {
  const [points, expirations, account, invite] = await Promise.all([
    requestJson(ENDPOINTS.pointsCurrent, { token, signal, fetchImpl }),
    requestJson(ENDPOINTS.pointsExpirations, { token, signal, fetchImpl }).catch(() => null),
    prefetchedAccount ? Promise.resolve(prefetchedAccount) : requestJson(ENDPOINTS.userInfo, { token, signal, fetchImpl }).catch(() => null),
    includeInvite ? readInviteState({ token, signal, fetchImpl }) : Promise.resolve(null),
  ])
  const data = points?.data ?? {}
  const plan = await resolvePlanName({ token, productId: data?.productId, signal, fetchImpl })
  const user = String(account?.data?.displayName ?? "").trim()
  const accountId = String(account?.data?.accountId ?? "").trim()
  return {
    ...(plan ? { plan } : {}),
    ...(user ? { user } : {}),
    ...(accountId ? { accountId } : {}),
    windows: pointsWindows(data, expirations?.data, invite),
  }
}
