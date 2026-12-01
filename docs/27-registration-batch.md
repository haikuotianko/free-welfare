# 27 注册批量执行与表单注册

最后更新：2026-11-27

本文记录 2026-11-24 之后的注册能力、批量执行脚本、表单注册协议和当前应用状态。历史的手动注册清单见 [25 应用注册状态](25-registration-status.md)。

## 1. 注册方式

`Site.registrationMode` 现在支持：

| 值 | 显示 | 含义 |
| --- | --- | --- |
| `unknown` | 注册状态未确认 | 还没确认该应用是否需要注册 |
| `none` | 无需注册 | 登录即可使用 |
| `auto` | 自动注册 | 签到/注册脚本首次运行自动完成注册 |
| `one_click` | 支持一键注册 | 运行结果提示后，点击按钮执行独立注册脚本 |
| `form` | 填写表单注册 | 注册需要用户补充必填资料，第一次运行返回表单，提交后继续 |
| `manual` | 需手动注册 | 需要真实客户端、短信、设备风控或人工处理 |

`form` 是 2026-11-25 新增的方式。它仍然复用独立 `register.js`，只是缺资料时不直接失败，而是返回 `formSchema`。

## 2. 批量执行脚本

脚本位置：

```text
tools/run-registration-batch.cjs
```

基本用法：

```powershell
node --env-file=.env tools/run-registration-batch.cjs
```

默认行为：

1. 遍历所有 `Site`；
2. 有启用中的 `register.js` / `register` capability 时执行注册脚本；
3. 没有注册脚本时回退执行一次签到脚本，用于发现仍能在签到流程里自动注册的应用；
4. 统一使用微信账号 `l`，缺失绑定时自动创建 `SiteAccount`；
5. 串行执行，结果实时写入 `data/reports/registration-batch-<timestamp>.json`。

常用参数：

| 参数 | 说明 |
| --- | --- |
| `--register-only` | 只跑有注册脚本的应用，不跑签到兜底 |
| `--site a,b,c` | 只处理指定应用 |
| `--limit N` | 最多实际执行 N 个脚本 |
| `--timeout-ms N` | 单次运行超时，默认 180000 |
| `--retries N` | 失败重试次数，默认 1；只重试 `worker_restarted` / 超时 |
| `--delay-ms N` | 应用之间的间隔，默认 1500 |
| `--no-bind` | 不为缺失的应用自动绑定 `l` |
| `--dry-run` | 只打印目标，不发请求 |
| `--api-base URL` | API 地址，默认 `http://localhost:3000` |
| `--account NAME` | 微信账号名，默认 `l` |

结果分类：

- `registered`：本次真正注册成功；
- `already`：账号已注册；
- `signin_succeeded`：签到兜底成功，注册状态未单独校验；
- `needs_register`：服务端明确要求注册/授权；
- `failed`：脚本、网络、接口或业务失败；
- `skipped`：没有注册脚本、注册脚本停用、账号未绑定或达到 limit。

脚本不会把失败写成成功；`worker_restarted` 会自动重试一次，仍然失败则保留原始错误。

> 批量脚本只使用用户自己已绑定的微信账号（默认 `l`），用于批量回归自己账号的注册/签到流程，不做批量创建账号、接码或绕过风控。

## 3. 表单注册协议

注册脚本发现必填资料缺失时，抛：

```js
throw ctx.manualRequired('请选择会员类型后继续注册', {
  details: {
    action: 'register',
    formSchema: [
      {
        key: 'memberType',
        label: '会员类型',
        type: 'select',
        required: true,
        options: ['拿货', '供货', '自穿', '其他'],
        defaultValue: '拿货',
        note: '拿货=wholesale，供货=supplier，自穿=seller，其他=staff',
      },
    ],
  },
});
```

前端行为：

1. 运行结果包含 `details.action = 'register'` 且存在 `formSchema` 时，账号页或运行详情页弹出 `ActionFormModal`；
2. 只展示 `required: true` 的字段；非必填字段由脚本使用默认值，不放进表单；
3. 用户提交后，表单值写入下一次 Run 的 `ctx.input`；
4. 注册脚本通过 `ctx.input` 读取，例如 `ctx.input.memberType`。

支持的字段类型：

```text
text / tel / number / textarea / select / checkbox
```

平台注意点：

- 运行操作 `/api/v1/runs/:id/action` 会把 `input` 一起传给注册脚本；
- 没有启用注册脚本时返回 `register_script_missing`，不再回退重跑签到脚本；
- 运行详情接口会带 `site.scripts`，前端只在存在启用注册脚本时显示注册按钮；
- 账户概览接口会带 `signIn.canRegister` 和 `signIn.registerScriptId`。

## 4. 通用资料与环境变量

常用注册资料优先读应用环境变量，键名固定：

| 环境变量 | 说明 |
| --- | --- |
| `sex` | 性别，`1` 男、`2` 女 |
| `birthday` | 生日，`YYYY-MM-DD`，默认 `2000-01-01` |
| `member_type` | 应用自己的会员类型；填了可跳过该字段的表单 |
| `purchaser_type` | 经营品类等应用自定义字段，如 `1,2,3` |

读取顺序：

```text
ctx.input（表单提交） -> ctx.env（应用/账号环境变量） -> 脚本默认值
```

应用环境变量在应用详情「环境变量」编辑；`data/apps/<key>/app.json` 的 `env` 只负责声明键和说明，值保存在数据库，重新导入不会覆盖已有值。

## 5. 微信头像和昵称

需要微信资料时使用：

```js
const response = await ctx.yyb.operateWxData({
  app_id: MINI_APP_ID,
  payload: {
    api_name: 'webapi_getuserinfo',
    data: {},
    env: 1,
    with_credentials: true,
  },
});
```

返回的 `response.data.result`（或 `response.result`）里通常有 `data` 字段，`JSON.parse(data)` 后可取：

- `nickName`
- `avatarUrl`
- `gender`

手机号仍使用 `ctx.yyb.getPhoneAuth({ appId })`，不同应用需要的字段不同：

- 新接口：`code`
- 旧接口：`encryptedData` + `iv`

## 6. 当前应用状态（2026-11-27）

### 已实测成功

| 应用 | key | 方式 | 结果 |
| --- | --- | --- | --- |
| 纳爱斯品质生活 | `nice` | auto | 已注册，`memberId=206054401` |
| 海天美味馆 | `haitian` | auto | 已注册，`memberId=8844516` |
| 谢瑞麟 | `tslj` | auto | 已注册，`member_id=9fbbb11123304bdbb4849ec8419969c9` |
| 七彩虹 | `colorful` | auto | 已注册，`memberId=440869` |
| 逢三得利吧 | `fsdlb` | auto | 已注册，积分 0 |
| 老板电器 ROKI | `roki` | auto | 已注册，`memberId=383755291777757184` |
| 加多宝Club | `jdbclub` | auto | 已注册，`memberId=JDB261124BK9S4C` |
| 洽洽会员俱乐部 | `qqhyjlb` | auto | 已注册（之前已注册） |
| 毛铺草本酒 | `maopu` | auto | 已注册，昵称 `会员73806734`，积分 0 |
| 安吉尔会员 | `ajier` | auto | 已注册，`memberId=21816431` |
| 白马智选 | `baimazhixuan` | form | 已注册，会员类型 `wholesale`，经营品类 `1,2,3` |
| 趣淘卡 | `qutaoka` | auto | 登录自动注册，签到 +10 分 |
| 上美广场 | `smgc` | one_click | 已注册，`getPhoneInfo` 绑定手机号，签到接口返回成功 |
| 活力伊利 | `hlyili` | one_click | 已注册，手机号 `180****8430`，注册后签到 +10 |
| 海澜之家 | `hlzj` | one_click | 已注册，`WxaRegister`，签到 +400 电力 |
| stokke | `stokke` | one_click | 已注册，`register/user/init`，每日签到 +10 |
| zippo会员 | `zippo` | one_click | 已注册，`register_member`，`memberLevel=vip1` |
| 携程会员 | `xchy` | one_click | 已注册，`userRegisterByToken`，uid `M2xzbl18bry38`，签到 +2 |
| 红人通告 | `rrk` | auto | 手机号授权注册 + 补齐必填资料，签到 +1 金币 |
| 美的会员 | `wx_midea` | auto | 手机号授权注册成功，VipScore=0；签到接口返回 D7010 |
| 爱儿心选 | `aierxinxuan` | one_click | 已注册，手机号 `180****8430`，注册后签到 +1 |
| Babycare | `babycare` | one_click | 已注册，`wxMinaBind` 绑定手机号，签到成功 |
| 倍轻松 BREO | `bqs` | one_click | 已注册，`login/phone` 绑定手机号，签到 +1 点 |
| 爱裹旧衣回收 | `aiguo` | one_click | 已注册 |
| 臭宝乐园 | `choubao` | one_click | 已注册 |
| 塔斯汀 | `tastien` | one_click | 已注册 |

### 已抽出注册脚本但被阻塞

| 应用 | key | 阻塞点 | 当前处理 |
| --- | --- | --- | --- |
| 谷雨 | `guyu` | `wxAppBindPhone` 返回“授权失败”；`code`/`encryptedData`/`phoneNumber` 三种方式均失败 | 注册脚本保留，停用 |
| 谭木匠 | `tmj` | 同为 Nascent ECRM，`wxAppBindPhone` 授权失败 | 脚本保留，实测失败 |
| 美孚臻享俱乐部 | `mobil` | 商城登录和手机号绑定成功，但 ULP `ulp_user_id=0`；`update-info` 返回 `ulp:请先登录` | 注册脚本保留，停用 |
| 发发藏宝洞 | `fafa` | `/user/registerOrBindUser` 返回 `HTTP 400 {}` | 注册脚本保留，停用 |
| 麦富迪会员 | `mfd` | `authorizeV2` 不返回 accessToken；`mobilePhoneV4` 返回风控错误 `-1` | 注册脚本保留，停用 |
| 名创优品 | `mcyp` | CJY `LoginbyWechatApplet` 返回 `code=500`“获取微信用户信息失败”；未拿到 openid | 仅解包和接口分析，未保留假脚本 |
| 战马能量星球 | `zhanma` | 注册接口存在，但 `wxlogin` / `wxphonelogin` 都不返回 `f1safe`；之前“成功”未持久化 | 脚本保留，需单独修复 |
| 顾家家居 | `gujiajiaju` | 注册接口强制要求数美/同盾/邦盛设备风控数据 | 注册脚本停用 |
| 烈儿宝贝 | `lieer` | 已重新解包，`registerOrBindUser` 对 code/encryptedData 均返回 400「当前微信版本过低」 | 注册脚本保持停用 |
| 未来荟 | `szgc` | 手机号 code 登录返回其他手机号会员，已加一致性校验；商户签到任务系统下线；平台访问 wlhmobile 触发 TLS legacy renegotiation | 注册/签到均停用 |
| 麻辣王子 | `malawangzi` | 注册配置要求头像/昵称/手机号；`/user/join` 返回 105021「入会失败」，页面含短信验证码 | 注册脚本待短信/人工 |
| RIO 微醺俱乐部 | `rio` | `/auth` 返回 `5001 未绑定RIO公众号`，需走公众号 OAuth 绑定；`bind-phone-by-code` 未认证 | 需公众号绑定，注册脚本停用 |
| 捷停车 | `jtc` | 登录 token 未解析出 userId；手机号注册/登录需短信验证码 | 需短信/人工 |
| 全棉时代 | `qmsd` | 已完整解包（11 个包），`/api/wx/main/login` 返回 `bind=no`，包内无手机号注册接口 | 需在小程序内登录注册 |

### 解包进度（2026-11-27）

- 本机微信缓存中共有 **97 个应用**（原 85 个 + 新访问到的 12 个），其中 **96 个已解包**。
- 本轮批量解包使用 `analysis/tools/unpack/unpack-cached-apps.cjs`；`wb` 因 `.vscode/settings.json` 非标准 JSON 导致 KillWxapkg 中断，改用 `extract-wxapkg.cjs` 极简解包（1 个 JS，主要是 H5 页面）。
- `bqs`、`sinsin` 在 KillWxapkg 的 `-pretty` 阶段占用 CPU 过久，已手动结束；已生成的 JS 分别为 1016 / 2629 个，足够分析。
- `txdt`（腾讯地图）按用户要求取消解包，不参与注册接口分析。
- `qmsd` 已完整解包 11 个包，仍未发现手机号注册入口。
- 剩余 **4 个应用本机没有 wxapkg 缓存**：
  `jyxe`、`xzyy`、`ydyc`、`yuexihui`。
- 新 AppID 已替换：`szgc` → `wx020209beec4251e0`（未来荟）、`ykb_all` → `wx973abe16617bcb41`、`rrk` → `wxf906d2ade27aaf00`（红人通告）、`wx_midea` → `wx49a622805968d156`（美的Midea）。`ykb_all` 新包签到已实测成功。
- 另外识别到 4 个不在当前 105 应用清单里的新包：收小二、海信商城、小邮有约、充电平台，已解包到 `analysis/packages/_recent/`，未导入应用清单。

### 其他

- `haier`：只支持短信注册。
- `xchy`、`rio` 等：本机微信缓存中没有 wxapkg，需要先打开小程序下载。
- `mscxh`：已重新解包，确认新接口 `POST /index.php?r=api/passport/new-login`，参数 `code/version=code/type=p/register_page/sign=openid`，待用 `l` 实测。
- `bqs`：`-pretty` 阶段长时间占用 CPU，已手动结束；`unpacked/` 已生成 1016 个 JS，足够分析，注册/签到已实测。

## 7. 新增应用注册的步骤

1. 确认本机微信缓存中存在 `__APP__.wxapkg` 和需要的分包；
2. 使用 `KillWxapkg` 解包到 `analysis/packages/<key>/unpacked`；
3. 搜索 `getPhoneNumber`、`register`、`bind`、`phone`、`mobile`、`encryptedData`，确认真实注册接口；
4. 新建 `data/apps/<key>/scripts/register.js`，复用已有 `Task` 类，不要重复登录/签名逻辑；
5. 需要资料时抛 `manualRequired + formSchema`，只列必填字段；
6. 在 `app.json` 增加注册脚本、`registrationMode` 和 `env` 声明；
7. 导入数据库并用 `l` 实测：先跑注册，再跑签到确认；
8. 失败就停用注册脚本并写清原因，不保留“看似成功”的假实现。

## 8. 已知限制

- 部分服务端要求 `encryptedData` 与 `wx.login` 会话密钥严格匹配，YYB 手机号授权会触发会话轮换，导致“授权失败”；
- 有赞/商城类应用经常要求商城 token + ULP/会员 token 两套状态，单纯绑定手机号不够；
- 数美、同盾、邦盛、Turing Shield 等设备风控无法在 Node/YYB 侧生成；
- CJY 等聚合登录要求 AES 请求体 + 特殊签名，且未注册时不一定返回 openid；
- 连续批量跑几十个应用时，YYB 手机号授权可能限流，失败结果需要隔一段时间复测。
