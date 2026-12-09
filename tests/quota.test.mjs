import test, { afterEach } from "node:test"
import assert from "node:assert/strict"
import { pointsWindows, readUsage, resolvePlanName } from "../src/quota.mjs"
import { installFetch, jsonResponse } from "./support.mjs"

const POINTS_WITH_MATCHING_TOTAL = { availablePoints: 9911, frozenPoints: 0, totalPoints: 9911, productId: null }

let restoreFetch = () => {}

afterEach(() => {
  restoreFetch()
  restoreFetch = () => {}
})

function routeFetch(routes) {
  return async (url) => {
    const target = new URL(String(url))
    const match = routes.find(([suffix]) => target.pathname.endsWith(suffix))
    if (!match) throw new Error(`unexpected request ${target.pathname}`)
    return match[1](target)
  }
}

test("totalPoints 跟随余额时不得产生 limit（回归）", () => {
  const windows = pointsWindows(POINTS_WITH_MATCHING_TOTAL)
  assert.equal(windows.length, 1)
  const main = windows[0]
  assert.equal(main.name, "积分")
  assert.equal(main.balance, 9911)
  assert.equal(main.display, "剩余 9911 积分")
  assert.equal(main.limit, undefined)
  assert.equal(main.amount, undefined)
  assert.equal(main.used, undefined)
})

test("冻结积分单独成窗口，不伪造总量", () => {
  const windows = pointsWindows({ availablePoints: 100, frozenPoints: 40, totalPoints: 140, productId: null })
  assert.equal(windows.length, 2)
  assert.equal(windows[1].name, "冻结积分")
  assert.equal(windows[1].balance, 40)
  assert.equal(windows[1].limit, undefined)
  assert.equal(windows[1].display, "冻结 40 积分")
})

test("即将过期只做 aside 窗口", () => {
  const windows = pointsWindows(POINTS_WITH_MATCHING_TOTAL, { windowDays: 31, totalExpiringPoints: 200, items: [] })
  assert.equal(windows.length, 2)
  assert.equal(windows[1].name, "即将过期")
  assert.equal(windows[1].aside, true)
  assert.equal(windows[1].balance, 200)
  assert.equal(windows[1].display, "31 天内过期 200 积分")
})

test("没有过期积分时不加窗口", () => {
  const windows = pointsWindows(POINTS_WITH_MATCHING_TOTAL, { windowDays: 31, totalExpiringPoints: 0, items: [] })
  assert.equal(windows.length, 1)
})

test("productId 为空即免费版", async () => {
  assert.equal(await resolvePlanName({ token: "fake", productId: null }), "免费版")
  assert.equal(await resolvePlanName({ token: "fake", productId: "" }), "免费版")
})

test("productId 非空时按 currentlyInUse 取套餐名", async () => {
  restoreFetch = installFetch(routeFetch([
    ["/api/products/list", () => jsonResponse({
      code: "0",
      data: [
        { productCode: "mb_svip_year", productName: "连续包年", transactionType: "SVIP", currentlyInUse: false },
        { productCode: "mb_svip_month", productName: "连续包月", transactionType: "SVIP", currentlyInUse: true },
      ],
    })],
  ]))
  assert.equal(await resolvePlanName({ token: "fake", productId: 42 }), "连续包月")
})

test("积分包接口报错时回落免费版", async () => {
  restoreFetch = installFetch(routeFetch([
    ["/api/products/list", (target) => {
      if (target.searchParams.get("transactionType") === "SVIP") {
        return jsonResponse({ code: "0", data: [{ productName: "连续包年", currentlyInUse: false }] })
      }
      return jsonResponse({ code: "INVALID_ARGUMENT", message: "购买积分包前需先成功购买SVIP商品", data: null })
    }],
  ]))
  assert.equal(await resolvePlanName({ token: "fake", productId: 7 }), "免费版")
})

test("readUsage 组装 plan / user / windows", async () => {  restoreFetch = installFetch(routeFetch([
    ["/api/points/current", () => jsonResponse({ code: "0", data: POINTS_WITH_MATCHING_TOTAL })],
    ["/api/points/upcoming-expirations", () => jsonResponse({ code: "0", data: { windowDays: 31, totalExpiringPoints: 0, items: [] } })],
    ["/user/info", () => jsonResponse({ code: "0", data: { accountId: 5491211, displayName: "M_934697" } })],
  ]))
  const usage = await readUsage({ token: "fake" })
  assert.equal(usage.plan, "免费版")
  assert.equal(usage.user, "M_934697")
  assert.equal(usage.accountId, "5491211")
  assert.equal(usage.windows.length, 1)
  assert.equal(usage.windows[0].limit, undefined)
})

test("额度接口 401 时抛出登录失效", async () => {
  restoreFetch = installFetch(routeFetch([
    ["/api/points/current", () => jsonResponse({ code: "100010", message: "数据异常" })],
    ["/api/points/upcoming-expirations", () => jsonResponse({ code: "090001", message: "数据异常" })],
    ["/user/info", () => jsonResponse({ code: "090001", message: "数据异常" })],
  ]))
  await assert.rejects(() => readUsage({ token: "fake" }), (error) => {
    assert.equal(error.status, 401)
    assert.equal(error.signIn, "expired")
    return true
  })
})

test("productId 非空且两次 products/list 都失败时不给 plan", async () => {
  restoreFetch = installFetch(routeFetch([
    ["/api/products/list", () => jsonResponse({ code: "080001", message: "服务异常", data: null })],
  ]))
  assert.equal(await resolvePlanName({ token: "fake", productId: 77 }), undefined)
})

test("套餐名取不到时 readUsage 不带 plan", async () => {
  restoreFetch = installFetch(routeFetch([
    ["/api/points/current", () => jsonResponse({ code: "0", data: { availablePoints: 10, frozenPoints: 0, productId: 78 } })],
    ["/api/points/upcoming-expirations", () => jsonResponse({ code: "0", data: { windowDays: 0, totalExpiringPoints: 0 } })],
    ["/user/info", () => jsonResponse({ code: "0", data: { accountId: 5491211, displayName: "M_934697" } })],
    ["/api/products/list", () => jsonResponse({ code: "080001", message: "服务异常", data: null })],
  ]))
  const usage = await readUsage({ token: "fake" })
  assert.equal("plan" in usage, false)
  assert.equal(usage.windows.length, 1)
})

test("同一 productId 的套餐名只查一次 products/list", async () => {
  let productRequests = 0
  restoreFetch = installFetch(async (url) => {
    const target = new URL(String(url))
    if (target.pathname.endsWith("/api/points/current")) {
      return jsonResponse({ code: "0", data: { availablePoints: 10, frozenPoints: 0, productId: 909 } })
    }
    if (target.pathname.endsWith("/api/points/upcoming-expirations")) {
      return jsonResponse({ code: "0", data: { windowDays: 0, totalExpiringPoints: 0 } })
    }
    if (target.pathname.endsWith("/user/info")) return jsonResponse({ code: "0", data: { accountId: 1, displayName: "M" } })
    if (target.pathname.endsWith("/api/products/list")) {
      productRequests += 1
      return jsonResponse({ code: "0", data: [{ productName: "连续包月", currentlyInUse: true }] })
    }
    throw new Error(`unexpected ${target.pathname}`)
  })
  const first = await readUsage({ token: "fake" })
  const second = await readUsage({ token: "fake" })
  assert.equal(first.plan, "连续包月")
  assert.equal(second.plan, "连续包月")
  assert.equal(productRequests, 1)
})
