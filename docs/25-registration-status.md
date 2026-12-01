# 25 应用注册状态与手动注册清单

最后更新：2026-11-27

最新注册能力、批量脚本和表单注册协议见 [27 注册批量执行与表单注册](27-registration-batch.md)。本文保留应用状态汇总和手动注册说明。

目标：区分“脚本问题”和“账号问题”。应用登录成功但服务端返回未注册、未授权、缺少手机号时，脚本无法自行完成注册，需要查看是否存在独立注册接口；没有接口或需要额外验证的，保持手动注册。

## 1. 已可自动/表单注册

| 应用 | key | 方式 | 当前状态 |
| --- | --- | --- | --- |
| 纳爱斯品质生活 | `nice` | auto | 已注册，实测成功 |
| 海天美味馆 | `haitian` | auto | 已注册，实测成功 |
| 谢瑞麟 | `tslj` | auto | 已注册，实测成功 |
| 七彩虹 | `colorful` | auto | 已注册，实测成功 |
| 逢三得利吧 | `fsdlb` | auto | 已注册，实测成功 |
| 老板电器 ROKI | `roki` | auto | 已注册，实测成功 |
| 加多宝Club | `jdbclub` | auto | 已注册，实测成功 |
| 洽洽会员俱乐部 | `qqhyjlb` | auto | 已注册 |
| 毛铺草本酒 | `maopu` | auto | 已注册，实测成功 |
| 安吉尔会员 | `ajier` | auto | 已注册，实测成功 |
| 白马智选 | `baimazhixuan` | form | 已注册，表单注册实测成功 |
| 趣淘卡 | `qutaoka` | auto | 登录自动注册，签到实测成功 |
| 上美广场 | `smgc` | one_click | 已注册，手机号绑定实测成功 |
| 活力伊利 | `hlyili` | one_click | 已注册，手机号绑定实测成功 |
| 海澜之家 | `hlzj` | one_click | 已注册，`WxaRegister` 实测成功 |
| stokke | `stokke` | one_click | 已注册，`register/user/init` 实测成功 |
| zippo会员 | `zippo` | one_click | 已注册，`register_member` 实测成功 |
| 携程会员 | `xchy` | one_click | 已注册，`userRegisterByToken` 实测成功 |
| 红人通告 | `rrk` | auto | 手机号授权注册并补齐资料，签到 +1 金币 |
| 美的会员 | `wx_midea` | auto | 手机号授权注册成功；签到接口 D7010，签到脚本停用 |
| 爱儿心选 | `aierxinxuan` | one_click | 已注册，手机号绑定实测成功 |
| Babycare | `babycare` | one_click | 已注册，`wxMinaBind` 绑定手机号实测成功 |
| 倍轻松 BREO | `bqs` | one_click | 已注册，`login/phone` 绑定手机号实测成功 |
| 爱裹旧衣回收 | `aiguo` | one_click | 已注册 |
| 臭宝乐园 | `choubao` | one_click | 已注册 |
| 塔斯汀 | `tastien` | one_click | 已注册 |

`auto` 脚本会先登录、再决定是否需要注册；`baimazhixuan` 的会员类型通过表单收集，其余必填资料使用环境变量/YYB 资料/默认值。

## 2. 已抽出脚本但被阻塞

| 应用 | key | 阻塞点 | 当前处理 |
| --- | --- | --- | --- |
| 谷雨 | `guyu` | `wxAppBindPhone` 返回“授权失败” | 脚本保留，停用 |
| 谭木匠 | `tmj` | 同为 Nascent ECRM，`wxAppBindPhone` 授权失败 | 脚本保留，实测失败 |
| 美孚臻享俱乐部 | `mobil` | 手机号绑定成功但 ULP `ulp_user_id=0`，`update-info` 返回 `ulp:请先登录` | 脚本保留，停用 |
| 发发藏宝洞 | `fafa` | `/user/registerOrBindUser` 返回 `HTTP 400 {}` | 脚本保留，停用 |
| 麦富迪会员 | `mfd` | `authorizeV2` 无 token；`mobilePhoneV4` 风控错误 `-1` | 脚本保留，停用 |
| 名创优品 | `mcyp` | CJY 登录/注册需要 AES + 特殊签名，当前 `LoginbyWechatApplet` 返回 500，未拿到 openid | 仅接口分析，未保留假脚本 |
| 战马能量星球 | `zhanma` | `wxlogin` / `wxphonelogin` 都不返回 `f1safe`，之前成功未持久化 | 脚本保留，待修复 |
| 顾家家居 | `gujiajiaju` | 注册接口要求数美/同盾/邦盛设备风控数据 | 注册脚本停用 |
| 烈儿宝贝 | `lieer` | 已重新解包，`registerOrBindUser` 对 code/encryptedData 均返回 400“当前微信版本过低” | 注册脚本停用 |
| 未来荟 | `szgc` | 手机号 code 登录返回其他手机号会员；商户签到任务下线；平台访问 wlhmobile TLS 失败 | 注册/签到均停用 |
| 麻辣王子 | `malawangzi` | `/user/join` 返回 105021「入会失败」，页面含短信验证码 | 注册待短信/人工 |
| RIO 微醺俱乐部 | `rio` | `/auth` 返回 5001「未绑定RIO公众号」，需公众号 OAuth 绑定 | 注册脚本停用 |
| 捷停车 | `jtc` | 登录 token 无 userId；注册需短信验证码 | 需短信/人工 |
| 全棉时代 | `qmsd` | 已完整解包 11 个包；登录返回 `bind=no`，包内无手机号注册接口 | 需在小程序内登录注册 |

这些应用不能靠重复运行签到脚本“碰运气”完成注册；注册脚本只在服务端真正返回成功时标记成功。

## 3. 需要手动注册/授权

| 应用 | key | 原因 | 手动处理 |
| --- | --- | --- | --- |
| 海尔 | `haier` | 只支持短信注册 | 用手机号在小程序注册 |
| 骆驼 CAMEL | `camel` | 手机号授权/注册 | 在小程序完成手机号授权 |
| 戴可思 | `dks` | 手机号授权后签到仍失败 | 用真实客户端完成授权 |
| 善羿科技 | `shanyi` | 设备已绑定其他账号 | 处理账号/设备绑定 |
| sinsin | `sinsin` | 需手机号授权 | 完成手机号授权 |
| 途虎养车 | `thyc` | 需绑定手机号 | 注册并绑定手机号 |
| 万家乐 | `wanjiale` | 需先注册 | 注册会员 |
| 丸丫甄选 | `wanyazhenxuan` | 有赞手机号授权 | 完成手机号授权 |
| 唯品会 | `wph` | 未绑定账户 | 绑定账户 |

> 这张表只列“需要账号动作”的应用。接口签名错误、活动结束、服务关闭、TLS 问题等不属于注册问题，见 `docs/23-qlscript-integration.md` 和 `docs/24-remaining-ql-apps.md`。

## 4. 平台里的记录方式

`Site` 字段：

- `registrationMode`：`unknown` / `none` / `auto` / `one_click` / `form` / `manual`
- `registrationNote`：注册说明

应用列表卡片和应用详情会显示注册标签；应用详情的“应用信息”里可以修改。`data/apps/<key>/app.json` 也支持这两个字段，重新导入时会同步。

注册脚本独立后：

- 有启用中的 `register.js` 时，运行详情的「一键注册」会提交注册脚本；
- 没有注册脚本时返回 `register_script_missing`，不会回退重跑签到脚本；
- `form` 模式第一次运行返回 `formSchema`，前端弹表单，提交值通过 `ctx.input` 回传；
- 应用环境变量支持 `sex`、`birthday`、`member_type`、`purchaser_type` 等通用键；
- 需要微信头像/昵称时使用 `ctx.yyb.operateWxData({ api_name: 'webapi_getuserinfo' })`。

详细命令、字段格式和批量脚本参数见 [27 注册批量执行与表单注册](27-registration-batch.md)。

## 5. 手动注册步骤

1. 在平台“账号”页确认当前使用的微信账号。
2. 在 PC 微信或手机微信打开对应小程序，使用同一个微信账号登录。
3. 完成会员注册/登录，按提示授权手机号；需要实名的应用按小程序要求补充资料。
4. 回到平台，进入应用详情，确认“注册方式”和“注册说明”已标记为“需手动注册”。
5. 手动运行一次签到脚本；如果仍提示未注册，检查是否登录了正确的微信账号。
6. 成功后可在应用信息里把注册方式改为“无需注册”，或保留“需手动注册”作为提示。

## 6. 为什么没有全部做自动注册

- 注册接口需要真实微信客户端的手机号授权密文，YYB 授权数据会被服务端按水印/会话密钥拒绝（如 `fafa`）。
- 注册接口需要设备风控数据（数美、同盾、邦盛、Turing Shield），Node/YYB 侧无法生成（如 `gujiajiaju`、`mfd`）。
- 部分应用需要商城 token 与会员/ULP token 两套状态（如 `mobil`），绑定手机号不等于完成入会。
- 部分应用需要短信验证码、地区、门店、邀请码或实名资料，无法只靠一次手机号授权完成。
- 部分注册接口在现有包中没有定位到，或依赖微信插件/H5 页面。
- 平台不做“伪造注册成功”。脚本只在服务端真正返回成功时标记成功；需要人工处理的应用保持“需手动注册”。

## 7. 历史记录

2026-11-17 的手动注册复测中，以下应用已在真实客户端注册并签到成功：`maopu`、`mcyp`、`mscxh`、`shanyi`、`sinsin`、`thyc`、`wanjiale`、`wanyazhenxuan`、`wph`、`haier`、`fafa`、`dks`、`mfd`、`sf`、`jsb`、`smgc`。这些历史结果只代表当时账号状态；后续新增账号仍按上表处理。
