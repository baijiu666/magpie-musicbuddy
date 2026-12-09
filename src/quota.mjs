import { FREE_PLAN_NAME } from "./manifest.mjs"
import { ENDPOINTS, requestJson } from "./http.mjs"

const CREDIT_UNIT = "积分"
const PLAN_TRANSACTION_TYPES = ["SVIP", "POINT_PACKAGE"]
const PLAN_NAME_CACHE = new Map()

function asArray(value) {
  return Array.isArray(value) ? value : []
}

function creditText(value) {
  return String(Number(value) || 0)
}

export function pointsWindows(points, expirations) {
  const available = Number(points?.availablePoints) || 0
  const frozen = Number(points?.frozenPoints) || 0
  const windows = [
    { name: "积分", balance: available, display: `剩余 ${creditText(available)} ${CREDIT_UNIT}` },
  ]
  if (frozen > 0) {
    windows.push({ name: "冻结积分", balance: frozen, display: `冻结 ${creditText(frozen)} ${CREDIT_UNIT}` })
  }
  const expiring = Number(expirations?.totalExpiringPoints) || 0
  if (expiring > 0) {
    const days = Number(expirations?.windowDays) || 0
    windows.push({
      name: "即将过期",
      balance: expiring,
      aside: true,
      display: `${days ? `${days} 天内过期` : "即将过期"} ${creditText(expiring)} ${CREDIT_UNIT}`,
    })
  }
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

export async function readUsage({ token, signal, fetchImpl = fetch, prefetchedAccount } = {}) {
  const [points, expirations, account] = await Promise.all([
    requestJson(ENDPOINTS.pointsCurrent, { token, signal, fetchImpl }),
    requestJson(ENDPOINTS.pointsExpirations, { token, signal, fetchImpl }).catch(() => null),
    prefetchedAccount ? Promise.resolve(prefetchedAccount) : requestJson(ENDPOINTS.userInfo, { token, signal, fetchImpl }).catch(() => null),
  ])
  const data = points?.data ?? {}
  const plan = await resolvePlanName({ token, productId: data?.productId, signal, fetchImpl })
  const user = String(account?.data?.displayName ?? "").trim()
  const accountId = String(account?.data?.accountId ?? "").trim()
  return {
    ...(plan ? { plan } : {}),
    ...(user ? { user } : {}),
    ...(accountId ? { accountId } : {}),
    windows: pointsWindows(data, expirations?.data),
  }
}
