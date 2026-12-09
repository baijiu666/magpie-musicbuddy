# MusicBuddy 任务 / 首登奖励 / 奖励领取逆向（tasks）

- 站点 `https://www.musicbuddy.cn/`；活动 `musicbuddy-msl`（campaign id 9、configVersion 9、2026-11-19 至 2026-12-31）；逆向日期 2026-12-09。
- 实测账号：A `M_934697`（accountId 5491211，有 1 个被邀请人）、B `M_469465`（accountId 5491867，已绑 `7WGAX9`）。
- 边界：本轮全部只读 GET；唯一 POST 是 `milestone/claim` 的一次「无资格」调用（`captures/63`），调用前后 overview 不变。
- 证据等级：抓包实证 / 反编译实证 / 配置实证 / 推断 / 未决。
- 前端 chunk（2026-12-09 从 `cdn-y.tencentmusic.com/fe/musicbuddy/base/assets/` 下载，字节数为实测）：`routes-zRZJeDi9.js` 2272、`point-center-page-Cxuw0meb.js` 2883、`invite-activity-page-CaheuRmh.js` 121934、`invite-activity-availability-DnURw6Ax.js` 23380、`post-login-account-identity-flow-Be6uzCwz.js` 142745、`main-B_K3Ttqf.js` 2477359、`electron-platform-adapter-VhhiwS3N.js` 6563。

## 0. 结论表

| # | 问题 | 结论 | 证据等级 |
|---|---|---|---|
| 1 | 是否存在任务中心 | 不存在。`/rewards` 是「积分信息」弹窗，三个 tab：完成任务获得积分 / 积分消耗规则 / 积分明细；第一个 tab 只渲染 `reward-rules` 两条文案，无按钮、无 POST | 反编译 + 抓包 |
| 2 | 首登奖励 | 存在，10000 积分（30 天），首次登录时服务端自动入账，流水标题「首次登录MusicBuddy赠送」；无领取接口，也无领取 UI | 抓包实证 |
| 3 | 每日登录 | 规则文案存在（1000 积分、当日有效、每天一次），但无签到/领取接口；账号 A 跨 12-08/12-09 两天只有一次登录事件，两天流水均无发放记录 → 未生效或只在「重新登录事件」发放 | 配置实证 + 抓包否定 |
| 4 | 签到 | 不存在。`/points/checkin`、`/points/daily-login`、`/sign-in/status` 全部 090013「该接口禁用」；前端 chunk 无签到页 | 抓包 + 反编译 |
| 5 | 邀请绑定奖励 | 自动发放，邀请人与被邀请人各 1000 积分（7 天有效），`grantStatus=SUCCEEDED`、`pointsGrantedAt` 与 `boundAt` 同秒；无领取接口 | 抓包实证 |
| 6 | 里程碑领取 | 唯一主动领取接口 `POST /api/referral/milestone/claim`；条件含「付费邀请人数 ≥ paidTargetCount=5」；`canClaimMilestone` 由服务端算，前端只取 `open && canClaimMilestone`；点击按钮直接发请求，无二次确认 | 抓包 + 反编译 |
| 7 | 幂等与频控 | 无 `ALREADY_CLAIMED`。绑定重复返回 `REFERRAL_ALREADY_BOUND`；里程碑重复领取预计 `REFERRAL_MILESTONE_INELIGIBLE`（服务端按 `milestoneReward!=null` 判）；频控码 `REFERRAL_BUSY` / `GROWTH_BUSY`（带 retryAfterMs） | 反编译 + 实测（无资格） |

## 1. 路由与数据来源

| 路由 | 页面 chunk | 调用的接口 |
|---|---|---|
| `/rewards` | `main` 内 `PointCenterPage`（懒加载壳 `point-center-page`） | 经 `electron-platform-adapter` 的积分客户端调用：`points/consumptions`、`points/rules`、`points/reward-rules`；余额/到期/计价（`points/current`、`points/upcoming-expirations`、`points/tools/price`）同一客户端，由积分入口与计价处使用 |
| `/pages/invite-activity` | `invite-activity-page` + `invite-activity-availability` + `post-login-account-identity-flow` | `referral/overview`、`referral/invitees`、`referral/rewards`、`referral/paidInvitees`、`referral/code/claim`、`referral/bind`、`referral/milestone/claim` |
| `/inspiration`、`/toolbox` | 内容/工具页 | `endpoints.json` 全量扫描未发现这两页的任务或奖励接口 |

- `/rewards` 的 tab 定义（`main`）：`[{key:"grant",label:"完成任务获得积分"},{key:"cost",label:"积分消耗规则"},{key:"flow",label:"积分明细"}]`；`grant` 分支渲染 `Noe`，只输出 `ruleName：incentiveRule` 列表。

## 2. 接口表

基础：`https://www.musicbuddy.cn` + 路径；鉴权头 `tme-header-token: <token>`（本地 `access` 是 JSON `{token,accountId}`，要取 `token` 字段；直接发整串会 100010）。`campaignKey` 固定 `musicbuddy-msl`。

| 接口 | 方法 / 参数 | 返回关键字段 | 错误码 | 证据 |
|---|---|---|---|---|
| `/openapi/musicbuddy/api/points/reward-rules` | GET | `items[{scene,sceneName,ruleName,incentiveRule,rewardPoints,validityDays,frequencySummary}]`；两账号返回一致，无 status | 090001 无 token；100010 token 无效；090013 路由禁用 | 抓包 |
| `/openapi/musicbuddy/api/points/current` | GET | `availablePoints,frozenPoints,totalPoints,productId` | 同上 | 抓包 |
| `/openapi/musicbuddy/api/points/consumptions` | GET `pageNo,pageSize` | `total,pageNo,pageSize,items[{consumptionId,title,pointDelta,entryType,displayDelta,balanceAfter,occurredTime}]`；`entryType` 取 `GRANT/DEDUCTION` | 同上 | 抓包 |
| `/openapi/musicbuddy/api/points/upcoming-expirations` | GET | `windowDays,totalExpiringPoints,calculatedAt,items[{expireDate,daysRemaining,points}]`；两账号当前为 0 条 | 同上 | 抓包 |
| `/openapi/musicbuddy/api/points/rules` | GET | `policyCode,pointRuleContent.compiledCode`（前端渲染的消耗规则 HTML/JS） | 090001/100010 | 抓包 |
| `/openapi/musicbuddy/api/points/tools/price` | GET `toolCode` | `toolCode,originalPoints,points,pricingSource,itemCode,reason`；缺 `toolCode` 返回 `INVALID_ARGUMENT` | 010001 / INVALID_ARGUMENT | 抓包（`captures/55`） |
| `/openapi/musicbuddy/api/referral/overview` | GET `campaignKey` | `campaign{...配置...}`、`open,inviteCode,badge,invitedCount,paidCount,songQualifiedCount,pointsAmount,promotionAmount,milestoneRemaining,canBind,canClaimMilestone,binding,milestoneReward` | 400 `campaignKey must not be blank`；错 key → 200 `campaign:null`；090001 无 token | 抓包 |
| `/openapi/musicbuddy/api/referral/invitees` | GET `campaignKey,pageSize,afterId` | `items[{invitationId,displayName,maskedPhone,avatarUrl,boundAt,songQualifiedAt,paidQualifiedAt,paidDisplaySlot,accessGrantStatus}],nextAfterId,hasMore` | 090001/100010 | 抓包 |
| `/openapi/musicbuddy/api/referral/rewards` | GET `campaignKey,pageSize,afterId` | `items[{rewardId,rewardStage,behaviorText,invitee,pointsAmount,promotionAmount,pointsValidDays,occurredAt,claimNo,claimedAt,grantStatus,pointsGrantedAt,pointsExpiresAt}],nextAfterId,hasMore`；是流水不是待领清单 | 同上 | 抓包 |
| `/openapi/musicbuddy/api/referral/paidInvitees` | GET `campaignKey` | `totalPaidCount,displayInvitees[{invitationId,displayName,avatarUrl}]` | 同上 | 抓包 + 反编译 |
| `/openapi/musicbuddy/api/referral/code/claim` | POST `{campaignKey}` | `data.inviteCode`（6 位 `[A-Z0-9]`） | `REFERRAL_*`（`invite.md` §2） | 反编译 |
| `/openapi/musicbuddy/api/referral/bind` | POST `{inviteCode}` | `bindingStatus=BOUND`、`inviteCode`、`rewards[]`（本次发放） | `REFERRAL_PHONE_REQUIRED`、`REFERRAL_SELF_INVITE`、`REFERRAL_ALREADY_BOUND`、`REFERRAL_CAPACITY_EXHAUSTED`、`REFERRAL_CAMPAIGN_CLOSED`、`REFERRAL_BUSY`、`REFERRAL_VERSION_CONFLICT` | 反编译 + 抓包（结果侧） |
| `/openapi/musicbuddy/api/referral/milestone/claim` | POST `{campaignKey}` | `rewardStage:"MILESTONE"`、`pointsAmount`、`promotionAmount`、`claimNo`（1..99，可空） | `REFERRAL_MILESTONE_INELIGIBLE`（实测）、`REFERRAL_CAMPAIGN_CLOSED`、`REFERRAL_BUSY`、`REFERRAL_VERSION_CONFLICT` | 抓包 + 反编译 |
| `/openapi/musicbuddy/api/session/bootstrap` | POST `{}` | `data:null`；不发放积分 | 090001/100010 | 抓包 |

- `milestoneReward` / `badge` 形状：`{code:"REFERRAL_PIONEER", number:1..99}`；前端只认这个 code 才显示称号编号。
- `rewardStage` 见到的值：`INVITER_BIND`、`INVITEE_BIND`（`MILESTONE` 由领取响应返回）；`behaviorText` 取值：`已登录`（绑定）、`已订阅`（付费）、`已作歌`。

## 3. 首登奖励

- 配置（抓包）：`FIRST_LOGIN`，10000 积分，`validityDays=30`，`frequencySummary=每个账号仅奖励一次`。
- 到账（抓包，`captures/60`）：账号 A `2026-12-08 21:04:12 +10000`；账号 B `2026-12-09 07:33:57 +10000`（与注册/首登同秒）。两条均为 `entryType=GRANT`，无对应 POST。
- 结论：首登奖励是登录事件的服务端副作用，插件无需也不能领取；新账号第一次登录后自动到账。
- 旁证：`upcoming-expirations` 对首登 30 天积分和邀请 7 天积分（`pointsExpiresAt=2026-12-15`）都返回 0 条，虽然两者都落在 31 天窗口内（可能因为批次已被扣费消耗，见 §8）。

## 4. 每日登录与签到

- 规则文案存在：`DAILY_LOGIN`，1000 积分、`validityDays=1`、每账号每天一次（抓包，两账号一致）。
- 无任何接口：`/points/daily-login`、`/points/checkin`、`/sign-in/status`、`/api/tasks`、`/points/tasks` 全部 090013（抓包，`captures/64`）；`main` 的懒加载表没有签到页或任务页 chunk；全 bundle 无「签到」「每日」字符串，`DAILY_LOGIN` 只用于把规则文案映射成展示 key `daily-login`。
- 流水证据（抓包）：账号 A 141 条记录里 GRANT 仅首登与邀请两条，无「每日登录MusicBuddy赠送」；账号 A 在 12-09 活跃（多条扣费）但仍无发放。
- 结论：**站点没有签到功能**；每日登录奖励在现有观测下未发放。最可能的口径是「每次重新登录时由服务端补发当日份额」，本项目仅有一次登录事件，无法证伪 → 未决（§8）。

## 5. 邀请活动：激励一 / 激励二 / 里程碑

- 配置（抓包）：`inviteLimit=10`、`paidTargetCount=5`、`milestoneLimit=99`、`inviterBindPoints=1000`、`inviteeBindPoints=1000`（各 7 天）、`songPoints=0`/`songPromotion=1000`（1 天）、`milestonePoints=5000`/`milestonePromotion=5000`（30 天）。
- 激励一（邀请新用户得积分和音乐推）：被邀请人 `bind` 成功即给双方各 1000 积分，`grantStatus=SUCCEEDED`、`pointsExpiresAt=+7 天`（抓包）；被邀请人「已作歌」（`songQualifiedAt != null`）后触发 `song*` 激励（`songPoints=0`、`songPromotion=1000`、1 天），推断记在邀请人流水，因为奖励流水的 `behaviorText` 取值含「已作歌」；音乐推「活动结束后统一下发」（前端文案，推断）。
- 激励二（成功邀请 5 人订阅得限量荣誉）：进度 = `overview.paidCount` 与 `paidInvitees.totalPaidCount`，目标 `campaign.paidTargetCount=5`；单个被邀请人用 `paidQualifiedAt` / `paidDisplaySlot` 标记「已订阅」。
- 里程碑领取：`GET overview` 的 `canClaimMilestone=true` 且 `milestoneReward=null` 时，`POST milestone/claim {campaignKey}`；返回 `rewardStage=MILESTONE`、`pointsAmount`、`promotionAmount`、`claimNo`。实测无资格：`REFERRAL_MILESTONE_INELIGIBLE` +「尚未达到付费邀请人数」，无状态变化（`captures/63`）。
- 前端：`canRedeem = open && canClaimMilestone`；按钮点击直接调用，无二次确认；成功后弹「兑换激励成功」；`milestoneRemaining` 是剩余称号数（当前 99）。

## 6. 可自动完成清单

| 动作 | 接口 | 触发时机 | 是否需人工 | 建议 |
|---|---|---|---|---|
| 领取自己的邀请码 | `POST referral/code/claim` | 登录后 `overview.inviteCode===null && open` | 否 | 已实现（`src/invite.mjs`）；只在 null 时调，避免未知的码轮换 |
| 绑定他人邀请码（+1000 积分） | `POST referral/bind` | 登录后 `canBind && binding===null` | 否 | 已实现；`REFERRAL_ALREADY_BOUND` 视为成功、`CAPACITY_EXHAUSTED` 换下一个码 |
| 里程碑兑换（5000 积分 + 5000 音乐推 + 称号） | `POST referral/milestone/claim` | 登录后 `open && canClaimMilestone && milestoneReward===null` | 否（无二次确认，无副作用风险由服务端资格兜底） | 已实现（0.3.2，`src/invite.mjs` 的 `milestoneMetadata`）：只在真资格时调一次，`REFERRAL_MILESTONE_INELIGIBLE` 记 `skipped` 不重试 |
| 首登 10000 积分 | 无接口 | 首次登录 | 否 | 登录即到账，不要写任何领取调用 |
| 每日登录 1000 积分 | 无接口 | 无 | 否 | 无可自动化动作；不要伪造签到请求 |
| 被邀请人作歌（推断给邀请人 1000 音乐推） | 无接口（服务端按 `songQualifiedAt` 判） | 被邀请人出歌后 | 是（要花 300 积分成曲） | 不作任务自动执行：成本 300 积分，且生成歌曲不可逆 |
| 完善资料（昵称/头像） | 未发现接口 | — | — | 站点没有该任务，也不发积分 |
| 绑定手机 | `POST mobile/loginBind`（需短信码） | 参与邀请前的前置条件 | 是 | 不发积分，只影响 `REFERRAL_PHONE_REQUIRED` |
| 关注公众号 / 分享 | 未发现奖励接口 | — | — | 无积分奖励，只有海报分享（无奖励字段） |

## 7. 积分消耗（补充）

- `points/tools/price`（已有实测，`captures/55`）：`generate_song` 300、`regenerate_song` 300、`extend_song` 120、`download_audio` 4800、`create_timbre` 600；`master_audio`、`mureka_9.5` 当前人群为 0。
- 流水里实际扣费项：模型调用（1–17 点/次）、歌词创作、风格词生成（17）、生成歌曲（300）。
- 本轮两个账号的积分：A 9633（10000+1000−扣费）、B 10998（10000+1000−2）。

## 8. 未决项

| # | 未决 | 现状 | 下一步 |
|---|---|---|---|
| 1 | 每日登录 1000 是否在「重新登录」时发放 | 两天只观测到一次登录事件；`session/bootstrap` 不发放；无任何接口 | 需要一次跨天重新登录（浏览器登录）后看流水；或确认规则是否仅文案 |
| 2 | `code/claim` 在已有邀请码时是否幂等 | 未调用（担心码轮换）；插件现有逻辑只在 null 时调 | 如需验证，选一个无分享价值的测试账号调用一次并比对 `inviteCode` |
| 3 | 里程碑重复领取的服务端错误码 | 前端用 `milestoneReward!=null` 拦截，服务端码未实测 | 只有真达到 5 个付费邀请人才能验证 |
| 4 | 首登 10000 的到期口径 | 文案 30 天，`upcoming-expirations` 返回 0 条 | 观察跨 30 天后余额与流水；可能首登积分不过期 |
| 5 | 邀请人被邀请人作歌的 1000 音乐推发放时点 | 文案「活动结束后统一下发」，`promotionAmount` 当前 0 | 活动结束后查 `overview.promotionAmount` |
| 6 | 新账号未绑手机是否仍发首登 10000 | 两个账号都已绑手机 | 用一个未绑手机的新会话登录后查流水 |

## 9. 产物

- 样本：`captures/60-points-ledger-grants-20261209.txt`、`61-referral-overview-20261209.txt`、`62-referral-rewards-autogrant-20261209.txt`、`63-referral-milestone-claim-ineligible-20261209.txt`、`64-points-task-endpoint-absence.txt`。
- 既有：`captures/34-points-reward-rules.txt`、`30`~`35`（referral）、`55`（计价）、`invite.md`（邀请全流程与错误码）。

## 10. 插件实现位置（0.3.2）

实现放 `src/invite.mjs`，与邀请流程同一处，共用 `invite` 开关。本节只记落点，不改上文结论。

| 项 | 位置 |
|---|---|
| 资格字段 | `referralState` 读 `data.open`、`data.canClaimMilestone`，`data.milestoneReward` 非空即 `hasMilestoneReward`（视为已领） |
| 触发条件 | `milestoneMetadata`：`open && canClaimMilestone && !hasMilestoneReward` 才调，overview 之后立即执行，与 `canBind` / `binding` 无关 |
| 接口 | `POST /api/referral/milestone/claim`，body `{campaignKey}`（`ENDPOINTS.referralMilestoneClaim`，key 从 `package.json` 的 `inviteCampaignKey` 读） |
| 结果 | 成功（`rewardStage === "MILESTONE"`）→ `metadata.milestone = { status: "claimed", pointsAmount, promotionAmount, claimNo }`；`REFERRAL_MILESTONE_INELIGIBLE` → `skipped`；其它 → `failed`，都带 `reason` |
| 失败策略 | 只调一次、不重试、不影响登录；选项关闭时不发请求 |
| 实测边界 | 两账号 `canClaimMilestone=false`（`captures/61`），真实兑换成功路径未触发；无资格调用见 `captures/63`（HTTP 200 + `REFERRAL_MILESTONE_INELIGIBLE`，无状态变化） |
