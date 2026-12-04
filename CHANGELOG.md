# Changelog

## 0.2.5 - 2026-12-04

### Added

- 新增账号绑定应用、给已有账号新绑定应用时，会自动检查并补跑当天已经错过的定时任务，不再等到第二天。
- 运行页新增「等待执行」状态，区分账号执行偏移等待和真正的队列排队；首页、时钟和设置页的队列统计也同步区分。

### Fixed

- 账号执行偏移改为按「计划时间 + 偏移」计算，不再从当前时间重新计算；偏移时间已过时立即执行。
- 补跑错过的定时任务和新绑定账号补跑时，也不会再额外等待一遍偏移时间。

## 0.2.4 - 2026-12-03

### Added

- 设置页「运行队列」新增「一键检查」：根据顶部账号选择检查全部账号或指定账号错过的定时任务，确认后可直接补跑。
- 新增通用确认弹窗组件与全局确认服务，统一替换项目内的原生 `window.confirm` 提问弹窗，支持危险操作样式、隐藏取消按钮和自定义内容。

### Changed

- 错过任务的检查按账号汇总显示账号名称和错过脚本数量；补跑时会原子推进计划时间，避免与 worker 重复执行。
- cron 计算工具移动到 `@free-welfare/domain`，API 和 worker 共用同一套实现。

## 0.2.3 - 2026-12-02

### Added

- 账号页应用卡片的签到状态和「距签到」旁显示对应签到脚本名称；点击可打开脚本信息弹窗，查看说明、文件、定时、最近/下次运行，并可直接用当前账号运行。
- 新增「脚本同步」页面：应用源批量下载脚本时由服务端创建同步任务，页面实时展示总进度、当前应用、每个应用的下载结果和日志；支持查看最近 20 次任务。
- 应用商店同步弹窗新增「开始同步并查看进度」，顶部新增「同步记录」入口，侧边导航新增「脚本同步」。

### Changed

- 应用源批量同步不再由浏览器逐个等待请求，改为创建服务端任务后跳转到进度页；单个应用失败不会中断后续下载。

## 0.2.2 - 2026-12-01

### Added

- 账号绑定和应用订阅两个穿梭框都支持「全选」：搜索过滤后只全选当前可见项，支持半选状态和一键取消。

## 0.2.1 - 2026-12-01

### Added

- 应用源同步弹窗新增「无更新」分组：已安装且应用信息、版本、脚本均未变化的条目单独展示，默认不勾选、批量同步时跳过，不再混入「更新应用」。
- 文件管理改为按应用源分类：新增「未分类应用」空间，已安装应用按所属订阅源分组展示，用户空间只保留用户自己的文件。

### Changed

- `APP_ENCRYPTION_KEY` 默认留空，留空时敏感配置以明文保存，不再自动生成加密密钥；已有加密数据和已生成的 `data/secrets.env` 密钥保持兼容，仍可正常解密。
- 应用源差异比较改为结构化 JSON 对比，避免 PostgreSQL `jsonb` 键顺序变化导致应用被误判为有更新。

## 0.2.0 - 2026-12-01

### Added

- 新增注册方式「填写表单注册」（`registrationMode=form`）：注册脚本可通过 `ctx.manualRequired` 的 `details.formSchema` 声明必填字段，账号页和运行详情页会弹出已有 `ActionFormModal`，提交值通过 `ctx.input` 传给下一次注册 Run。支持 `text / tel / number / textarea / select / checkbox`，只展示必填字段。
- 新增注册通用资料约定：应用环境变量 `sex`（1 男 / 2 女）、`birthday`（`YYYY-MM-DD`）、`member_type`、`purchaser_type` 等；脚本按 `ctx.input → ctx.env → 默认值` 读取。需要微信头像/昵称时使用 YYB `operateWxData(webapi_getuserinfo)`。
- 新增批量注册执行脚本 `tools/run-registration-batch.cjs`：遍历全部应用，优先执行启用中的注册脚本，没有注册脚本时回退签到一次；支持 `--register-only`、`--site`、`--limit`、`--dry-run`、`--no-bind`、超时/重试/间隔等参数。结果写入 `data/reports/registration-batch-<timestamp>.json`，不会把失败记为成功。
- 新 AppID 批量替换：`szgc` 更新为 `wx020209beec4251e0`（未来荟）、`ykb_all` 更新为 `wx973abe16617bcb41`（新包签到实测成功）、`rrk` 更新为 `wxf906d2ade27aaf00`（红人通告）、`wx_midea` 更新为 `wx49a622805968d156`（美的Midea）。对应新包已解包并写入 `analysis/packages/<key>/unpacked`；`szgc`、`rrk`、`wx_midea` 的旧脚本待按新包重写。另识别到 4 个不在当前清单里的新包（收小二、海信商城、小邮有约、充电平台），保存在 `analysis/packages/_recent/`。剩余无缓存应用降为 `jyxe`、`xzyy`、`ydyc`、`yuexihui` 4 个。
- 新增批量解包脚本 `analysis/tools/unpack/unpack-cached-apps.cjs`：按 `data/apps/<key>/app.json` 的 `appId` 扫描本机微信缓存，复制全部 `.wxapkg` 到 `analysis/packages/<key>/raw/` 并调用 KillWxapkg 解包；支持 `--keys`、`--limit`、`--force`、`--dry-run`，每个应用写 `unpack.log`，汇总写 `unpack-summary.json`。本机缓存的 97 个应用中已解包 96 个；`wb` 使用 `extract-wxapkg.cjs` 绕过非标准 JSON，`txdt` 按用户要求取消。
- 新注册实测成功：`aierxinxuan`（手机号 code + registerKey）、`babycare`（`wxMinaBind` 绑定 encryptedData/iv）、`bqs`（`login/phone` 绑定手机号）、`qutaoka`（登录自动注册）、`smgc`（`getBaseInfo` + `getPhoneInfo`）、`hlyili`（`/auth/account/register`）、`hlzj`（`GetDecryptMobile` + `WxaRegister`）、`stokke`（`register/decrypt/phone` + `register/user/init`）、`zippo`（`/api/users/phone` + `register_member`）、`xchy`（`mobileAuthenticate` + `userRegisterByToken`）；十个应用注册后签到均验证通过，签到脚本已启用并补充「未注册 → 一键注册」提示。
- 拆分/补齐独立注册脚本：`maopu`、`ajier`、`baimazhixuan` 已用 `l` 实测注册成功；`baimazhixuan` 使用表单注册。`guyu`、`tmj`、`mobil`、`fafa`、`mfd`、`mcyp`、`zhanma`、`qmsd` 等已解包并定位接口，但分别被手机号授权会话、ULP 登录、HTTP 400、Turing Shield、CJY 签名、`f1safe` 或分包缺失阻塞，注册脚本保留并记录失败原因，不伪造成功。
- 修复注册操作链路：`/api/v1/runs/:id/action` 现在会把 `input` 传给注册脚本；没有启用注册脚本时返回 `register_script_missing`，不再回退重跑签到脚本；运行详情接口补充 `site.scripts`，账户概览补充 `signIn.canRegister` / `registerScriptId`，前端只在存在启用注册脚本时显示注册按钮，并区分「一键注册」和「填写表单注册」。
- 应用列表注册方式筛选、应用详情下拉和应用标签新增「填写表单注册」；`packages/shared` 的 `REGISTRATION_MODES` 同步增加 `form`。
- 文档：新增 [27 注册批量执行与表单注册](docs/27-registration-batch.md)，更新 [25 应用注册状态](docs/25-registration-status.md)、README、文档索引、脚本开发指南、脚手架状态和 API 设计中的 `form` 注册方式。
- 一键注册独立成应用脚本：爱裹旧衣回收、臭宝乐园新增「注册」脚本，可直接在应用详情的应用脚本里运行测试；签到脚本发现未注册时提示运行「注册」脚本，运行详情的「一键注册」按钮也会改为提交该应用的注册脚本。同时修复运行详情里「重跑」「一键注册」按钮被布尔 prop 默认值隐藏的问题。
- 应用详情运行脚本时优先使用顶部当前账号；当前账号还没绑定到该应用时会先用站内确认弹窗提示，用户确认后才绑定并运行，不再误用其他账号或直接自动绑定；当前账号在该应用里被停用时，会提示到账号页启用。停用账号不会出现在运行账号选择里，避免误用已停用账号提交运行。
- 应用页新增按注册方式筛选：未确认、无需注册、自动注册、一键注册、填写表单注册、手动注册。
- 手机端底部导航精简为「首页、账号、运行、我的、更多」，其余菜单收进「更多」底部弹窗。
- 微信账号支持自定义别名：在账号配置弹窗里填写，留空则使用 YYB 返回的名称；别名会显示在账号卡片、顶部账号选择器、运行/订单/日志等位置。新增迁移 `20261124074342_add_wechat_account_alias`。
- 账号页：多账号卡片在手机端改为横向滚动；新增每个微信账号的「不启用」Switch 开关，停用后自动计划和手动运行都会跳过，停用账号在列表中排在启用账号之后；移除账号卡片和应用详情里的「设为当前」按钮，保留顶部账号选择器用于总览、运行、商品、兑换记录等页面筛选；停用账号不会出现在顶部账号选择器里，已选中的账号被停用时自动回到「全部账号」。
- 新增迁移 `20261124064647_add_wechat_account_disabled`，为 `WechatAccount` 增加 `disabled` 字段。
- 登录/初始化密码最小长度改为 6 位；密码、用户名等参数校验失败时返回明确中文提示（如“密码至少 6 位”），不再只显示“请求参数不合法”。
- 应用商店、账号、新手引导和设置页的表单操作反馈改为顶部固定 Toast：成功/失败提示不再受页面滚动位置影响，错误显示 6 秒、成功显示 3 秒，可手动关闭；应用下载成功后的 Toast 还带「打开应用」链接。
- 修复默认应用源同步失败：应用和脚本的 `bundle_url` 现在支持相对路径（如 `bundles/aierxinxuan.json`），会按 `index.json` 地址解析；默认 Free Welfare 脚本源可以正常同步。
- 设置页和新手引导的配置项新增来源标记：`环境变量`、`已保存`、`默认值`、`未配置`。YYB 地址/令牌、脚本源和 Server酱 token 会标明是来自 `.env`/容器环境变量、页面保存到数据库，还是使用内置默认值。
- 首次登录新增两步新手引导：先配置 YYB（地址、`YYB_INTEGRATION_TOKEN`、`YYB_PROTOCOL_TOKEN`），再添加应用源。YYB 的「测试连通」会真实请求 `/health`、`/integration/module-manifest.json` 和 `/integration/accounts`；应用源测试会真实下载 `index.json` 并显示脚本/应用数量。已有 YYB 账号时协议令牌项直接显示已勾选，没有账号时显示「添加账号」入口。引导完成状态持久化，之后不会重复弹出，可在设置页重新打开；首次创建管理员时仍只允许空库注册。
- 官网新增「下载与安装」专区：自动识别当前系统并推荐 Windows 安装包、macOS 脚本、Linux/Docker/NAS 或 npm；提供安装包/源码/Compose/镜像下载入口、SHA-256 校验、逐步命令、复制按钮、方式对比和常见问题。
- 部署更新更稳：Docker Compose 的 Worker 现在会等 API 健康（迁移完成）后再启动；新增 `deploy/compose/update.sh`，并补充 NAS 生产实例与本地开发实例并行、数据库/数据目录/微信账号隔离和升级回滚说明。
- 账号页改为顶部账号卡片：显示账号状态、YYB/OpenID、应用数、今日成功、执行偏移和表单数，点击卡片切换下方应用内容，默认选中第一个；应用列表支持按积分升序/降序（再点恢复默认）；添加/移除订阅应用改为可搜索的双栏穿梭弹窗，支持批量勾选和保存差异；倒计时旁的「详情」直接跳到应用详情的脚本区。
- 应用详情在积分别名旁新增「积分有效期」：支持不设置、按天数（1-3650 天）、月过期和年过期；保存到 `Site.config.pointsExpiry`，应用头部显示对应规则。
- 新增「运行日志」页 `/logs`：日志持久保存在 PostgreSQL、不自动清理；支持按日志内容、账号、应用、运行状态、日志级别和时间范围筛选，50 条/页，可跳转运行详情；运行页增加「全部日志」入口，移动端底部导航增加「日志」。
- 日志页的「运行详情」改为当前页弹窗展示，不再跳转运行页；所有弹窗支持按 Esc 关闭（嵌套弹窗只关闭最上层），行为与点击关闭一致。
- Docker 构建文件改为仓库根目录 `Dockerfile`，并新增根目录 `docker-compose.yml` 快捷入口，支持在仓库根目录直接 `docker compose up -d --build`；GitHub Actions 和 `deploy/compose` 已同步使用根目录 Dockerfile。
- Docker 部署新增 YYB 共用网络：`api` / `worker` 加入 `${YYB_DOCKER_NETWORK:-qinglong_default}` 外部网络，YYB 侧必须使用同一个网络名；官网和部署文档补充 YYB-Go-Enhanced 部署步骤、网络配置与验证命令。
- 修复官网截图被纵向拉伸的问题：截图图片现在按原始宽高比显示，桌面和手机端都不再变形。
- 修复 Docker / 生产环境首页白屏、`/assets/*` 404 的问题：API 静态目录现在指向 `apps/web/dist/assets`，与 Vite 构建产物路径一致。
- Docker 镜像改为多阶段按需安装生产依赖：运行时不再携带 pnpm 缓存、TypeScript 类型声明、source map 和 Prisma CLI 未使用的引擎文件；`prisma` 改为生产依赖以保留启动迁移，镜像体积明显减小。
- 重做官网「下载与安装」：改为 Windows / NAS·Docker / macOS / Linux / 开发者五个 Tab，默认按系统推荐并支持键盘切换；YYB 前置依赖和高级配置改为折叠，不再平铺所有方案。新增 `deploy/compose/install.sh` 一键安装脚本（生成密钥、创建网络、启动预构建镜像），文档同步收敛为「先选一种 + 折叠详情」。NAS/Docker 页加入群晖、飞牛 fnOS、威联通、TrueNAS、Unraid、极空间、绿联入口；NAS 主推可直接粘贴的环境变量版 `docker-compose.yml`（不再依赖 `.env`），SSH 一键脚本降为可选，并增加浏览器生成密钥；首次启动会自动生成并持久化 `APP_ENCRYPTION_KEY` / `AUTH_SESSION_SECRET`，不再要求部署前填写，YYB 等配置可启动后在设置页填写。
- Docker / NAS 默认宿主机 API 端口从 `3000` 改为不常用的 `31888`，容器内部仍监听 `3000`；端口冲突时可在 `.env` 覆盖 `API_HOST_PORT`。
- 新增多种部署方式：Docker Compose、GHCR 预构建镜像（amd64/arm64）、NAS 专用 Compose、Windows 安装包/脚本、macOS 双击启动、Linux systemd，以及 npm 手动安装；原生方式内置 PostgreSQL，不再要求单独安装数据库。安装包自带 Node.js 运行时，首次启动联网安装依赖并构建，输出在 `release/windows/Free-Welfare-Setup-<版本>.exe`。
- 新增 `20261121100000_schema_drift` 迁移，补齐 `Run.notBefore`、`Site.registrationMode/registrationNote/runTimeoutMinutes`、`SiteAccount.disabled`、`WechatAccount.timeOffsetMinutes` 和缺失索引；修复全新数据库执行迁移后 Worker 报 `column Run.notBefore does not exist` 的问题。

- 初始化 GitHub 仓库与官网：主仓库 `free-welfare` 包含平台代码、文档和官网静态页，脚本仓库 `free-welfare-scripts` 包含 104 个应用脚本及 `index.json`/`bundles`；官网通过 GitHub Pages 发布在 <https://haikuotianko.github.io/free-welfare/>，截图中的账号名称、ID 和手机号已脱敏。
- 账号页签到记录长文本改为桌面单行省略、手机两行截断，应用操作按钮固定在右侧，不再被长错误信息挤到下一行；完整内容仍可悬停查看或点状态标签打开运行日志。
- 新增「YYB 请求」页和菜单：记录 API/Worker 对 YYB 的全部请求（取码、手机号授权、小程序数据、刷新账号、同步账号、扫码创建/查询/确认、健康检查、账号列表），支持按类型、成功/失败、微信账号、应用过滤和分页；账号和应用改为文本搜索，支持输入名称或 ID（带建议和 300ms 防抖）。
- 总览队列改为每 3 秒单独刷新，不受 5 分钟缓存影响；新增今日 YYB 请求总数和成功/失败统计卡片。
- 账号页应用卡片在手机尺寸下积分靠左显示，操作按钮靠右，同一行两端对齐；桌面端保持积分和操作按钮在右侧同一行。
- 账号页应用环境变量支持引用当前账号的表单配置项：值输入框后新增“选择表单项”，选择后保存为 `{{form.<模板ID>.<字段>}}`，worker 运行时按该账号的表单值解析，仍保留手动输入；表单值为空时回退到应用默认环境变量。
- 修复浓五的酒馆积分脚本在缓存 JWT 过期后不重新登录的问题：读取缓存时检查 JWT 的 `exp`，并识别服务端英文 `JWT expired` / 401/403 响应，过期后清缓存重新登录并重试；已实跑验证积分 120 同步成功。
- 应用详情编辑/新增/删除脚本后不再整页刷新跳回顶部：脚本列表就地更新，并在页面顶部显示小提示（成功绿色、失败红色，约 2.6 秒自动消失），保存失败也显示在提示里。
- 应用详情中已停用的脚本：运行按钮直接禁用，并在脚本卡片内显示“脚本已停用，启用后才能运行”的提示，不再把提示打到页面顶部；运行失败的错误也改为显示在对应脚本卡片下。
- 账号页「待运行」增加签到时间倒计时：按签到脚本的下一次计划时间叠加账号执行偏移，显示“距签到 X天 HH:MM:SS”；已过计划时间显示“时间已过”，脚本定时关闭显示“定时已关闭”，并提供进入应用详情的「详情」入口；账号概览每分钟自动刷新。
- 设置页运行队列新增「启动时补跑错过的定时任务」：worker 启动时只检查一次计划时间已过但未运行的脚本，开启则补跑，关闭则直接推进到下一个周期；默认开启。
- 应用详情点击「运行」不再跳转到运行页，改为在当前页面弹出运行日志窗口，实时显示状态和日志，支持重跑、关闭和“在运行页查看”。
- 总览页改为 5 分钟缓存 + 骨架屏：首次进入无缓存时显示卡片骨架；再次进入立即用缓存渲染（按账号分别缓存），5 分钟内不重复请求接口，过期后在后台刷新；SSE 运行事件仍会触发刷新，手动刷新强制拉取并显示“刷新中”和更新时间。
- 运行页应用筛选从下拉选择改为文本搜索：输入应用名称、key 或 AppID（不区分大小写）即可过滤运行记录，支持一键清空；无匹配时显示当前关键词和清空入口。
- 运行状态和日志实时刷新：SSE（重）连接后自动补拉一次列表和当前详情，避免断线期间的事件丢失；选中的启动中/运行中任务增加 1 秒一次的后备刷新，直到进入成功/失败等终态；排队和启动阶段立即写入首条日志，日志区显示“正在启动/排队中/等待输出”，不再一直停在“启动中 + 暂无日志”。
- 账号环境变量面板在深色模式下改为深色底、说明文字提高对比度，修复“仅对当前账号生效…”和“保存后立即用于…”在深色模式看不清的问题；补齐 brand 200/300/400/950 色阶。
- 移动端页面优化：SDK 文档代码块不再撑破卡片并支持窄屏换行；应用详情图标输入在手机上改为上下布局；底部导航把“商店”替换为更常用的“应用”；头部时钟、账号切换、主题、退出按钮统一到 40px 触控高度；应用列表“管理”链接扩大点击区域；仪表盘和应用商店加载中显示“检查中/加载中”，避免闪现“异常/0 个”。
- 账号页每个账号的应用列表增加搜索框，支持按应用名称、key、AppID 过滤，并与状态筛选、分页联动；搜索后应用数量和各状态数量同步更新。
- 账号应用新增账号级环境变量配置：`SiteAccount.envVars` 使用 JSON 存储，账号页每个应用卡片可编辑 KEY/VALUE；运行时账号变量覆盖应用默认环境变量，未配置或值为空时使用应用默认值。该配置适用于青龙模式和多账号不同凭据的场景。
- 蜜雪冰城（mxbc）改为青龙模式：读取环境变量 `MXBC_ACCESS_TOKEN`，使用 SHA256withRSA 调用 App 的 `customer/info` 和 `customer/signin`，支持 `MXBC_APP_VERSION` / `MXBC_APP_CHANNEL` 覆盖；未配置 token 时提示配置。当前测试 token 为小程序 token，签到仍返回“请升级至最新版本”，脚本保持停用，待填入 App 抓包 token。
- 核查 GitHub 小程序版 mxbc 脚本：用 YYB 取码复现其 RSA + 小程序请求头 + `version 2.8.28` 流程，登录和 `customer/info` 成功，`customer/signin` 仍返回“请升级至最新版本”；尝试多个版本/Referer 后结果一致，确认是账号/服务端版本限制，脚本继续停用。
- 新增「立乐家」小程序（AppID `wxb9f68ca2da513bb2`，包 135）：只接入登录、签到状态和每日签到接口；真实账号签到成功并已启用，未接入抽奖/积分/商品。
- 新增「爱儿心选」（`wx1fb666a33da7ac88`，包 164）、「麻辣王子」（`wxe8189d7d692db172`，包 6）、「所有女生」（`wx7d1403fe84339669`，包 1724）：解包后只接入登录、签到状态和签到接口；三个真实账号均已签到成功并启用。爱儿心选签到接口被 WAF 按路径拦截，脚本用 `/member//sign/status`、`/member//daily/sign` 绕过后端归一化路径；麻辣王子默认签到活动 `7475`，所有女生默认活动码 `D2L0T1T4`，均可用应用环境变量覆盖。
- 甜润世界（trsj）修复脚本里 `options.form` 未定义导致的运行错误；针对服务端频繁返回 500/502/503 HTML 的问题，所有业务请求加入 4 次退避重试。真实账号实测登录可恢复，但签到仍固定返回 `{code:502,msg:"请绑定手机号！"}`，需先在小程序绑定手机号，脚本保持停用。
- 按最新小程序包更新五个应用：战马能量星球（182）缓存登录返回的 `skey` 后签到/任务通过；iQOO 社区（263）改用 YYB `operateWxData(webapi_getuserinfo)` 用户资料密文登录，签到/抽奖通过；康师傅畅饮社（908）改为 `club.ksf.cn` / `nclub.ksf.cn` 并用 `rawBody` 发送 form，签到通过；小铛家（25）改为手机号授权登录 + `/app/score/sign`，但服务端仍返回“系统繁忙”；甜润世界（101）登录正常但签到要求先绑定手机号。战马、iQOO、康师傅签到脚本已启用；小铛家、甜润世界保持停用。
- 账号卡片“表单资料”改为“配置”弹窗，执行偏移移入配置；移除“刷新账号”按钮，账号不可用时状态标签显示刷新图标，点击状态标签即可刷新账号。
- 小米社区（xmsq）首登票据改为通过 YYB `operateWxData(webapi_getuserinfo)` 获取微信用户资料密文，`tokenLogin` 成功并写入 `ctx.cache`；同时修复 STS 多条 `Set-Cookie` 未完整保存导致业务接口 401 的问题，实测签到成功。
- 账号页应用列表支持按全部/待运行/成功/失败/禁用筛选和分页；每个应用可单独刷新状态（只运行该应用的签到脚本），并可为“微信账号 × 应用”绑定单独启用/禁用自动运行；禁用后 Worker 不再自动为该绑定创建运行。
- Phase 0 脚手架：pnpm monorepo、NestJS API、Vue 3 Web、Worker、Prisma/PostgreSQL、Docker Compose。
- 基础模块：认证、设置、YYB 账号同步、应用/网络、脚本/源、绑定、任务、运行、通知。
- `pnpm check:yyb`：检查 YYB 可达性、集成接口和 token 配置。
- 应用详情页：编辑应用信息、脚本模式（平台/青龙）、应用配置 JSON、环境变量、网络配置（只填根 URL，自动补 `https://` 并生成白名单）、查看绑定账号、删除应用。
- 应用内脚本：名称、简介、脚本文件、参数、启用/编辑/删除；脚本文件支持查看/新建/编辑/删除。
- 图标支持在线 URL、应用目录图片选择和本地上传；应用列表/详情显示图标。
- 网络白名单同时支持 http/https；显式 `http://` 不再被改写成 `https://`。
- 脚本能力选项移除；能力不再手动勾选，改由脚本运行时声明。
- 青龙兼容模式：应用级环境变量加密存储，可注入 `process.env`；平台脚本通过 `ctx.env` 读取。
- 脚本 SDK 扩展：app/account/user/yyb/http/cache/log/crypto/env/config/products/grab/points/activities/orders/notify/artifacts/state/time/retry。
- 文件管理：用户空间 + 每个订阅源空间；目录浏览、文本查看/编辑、新建文件/目录、上传、重命名、删除、图片预览、下载。
- 应用账号绑定/解绑；应用脚本手动运行，`worker_threads + vm` 运行器支持平台 SDK 和青龙兼容模式。
- 应用脚本 cron（5 段 + 时区）按绑定账号自动创建 Run。
- 脚本定时新增可视化编辑弹窗：支持每天/每周/每月/每隔几分钟/每小时/自定义 cron，并显示中文说明；脚本编辑移除时区输入，统一按北京时间执行。
- 应用脚本编辑表单改为显示在当前脚本卡片下方；新增脚本时仍在列表上方显示，编辑其他脚本时表单位置自动跟随。
- 订阅源 `index.json` 同步、bundle 下载/校验、安装/更新/回滚、启停。
- 运行详情展示应用脚本、文件路径、运行账号和日志；运行支持超时/异常记录。
- 三福应用脚本：`login.js`、`sign-in.js`、`points.js`、`products.js`、`grab.js`、`exchange.js`。
- 三福签到不再自动同步商品；商品/抢购脚本默认停用，避免测试期持续请求。
- 抢购页：抢购商品库存/状态，默认手动刷新，可选 3-60 秒自动刷新；支持“同步一次”和立即刷新。
- 活动 / 任务页、兑换记录页、通知记录页。
- 首页统计新增积分、商品、活动数量。
- 签到脚本写入每日签到活动。
- 运行失败自动写通知记录（配置 Server酱 时同时发送）。
- Worker 启动时回收上次进程遗留的 running Run，标记为失败。
- 账号页多账号总览：每个应用账号显示积分（按应用自定义名称）、今日签到状态和最近签到记录。
- 顶部当前账号切换：积分、运行、订单、首页按当前账号过滤；账号页可设为当前。
- 新增 `GET /api/v1/accounts/overview`。
- 首页统计改为聚合接口 `/api/v1/dashboard`：今日运行/成功率、积分/过期、商品/抢购库存、账号、应用/脚本、活动、订单、通知、下次定时。
- 顶部当前账号切换会同步过滤首页积分和运行统计。
- 404 页面。
- SDK 新增 `ctx.args` 参数数组和 `ctx.time.sleepUntil`；补充开发者文档和模板。
- 应用级积分别名：`Site.pointsName` 默认“积分”，各应用可自定义；统计默认显示“积分”，选中账号后按应用显示自定义名称。
- 应用创建/编辑支持积分别名；通用页面占位符和示例改为“示例应用 / api.example.com / 积分”，移除代码中的三福硬编码。
- 多应用批量接入：新增 `tools/import-apps.cjs` / `pnpm import:apps`，按 `data/apps/<key>/app.json` 幂等创建应用、根 URL、脚本、环境变量，可 `--bind-all` 批量绑定账号。
- 解包本机 PC 微信缓存中的 13 个小程序并补充解包 member/onecrm/memberCenter/shop 等子包，新增 `analysis/packages/aima/` 接口文档；爱玛新增积分、积分商品、会员任务脚本。
- 大参林、华住、雀巢、好人家、天牛、绿鼻子、五个女博士、风云再起新增独立积分脚本；雀巢新增会员任务脚本；积分/任务接口均来自解包。
- 金巴厘杯中空间新增积分商品和会员任务脚本，商品同步 20 个、任务同步 3 个；爱玛同步 37 个积分商品和 3 个任务。
- 风云再起北京用极简解包器绕过 `.vscode/launch.json` 格式化失败，新增奇豆积分脚本和奇豆商品脚本（15 个）；活动接口返回空，暂未落脚本。
- 新增 `analysis/tools/unpack/extract-wxapkg.cjs`：只拆已解密 wxapkg，不格式化，专门处理 KillWxapkg 中断的包。
- 新增「应用商店」：订阅多个应用源，统一查看/搜索全部源应用，下载或更新应用脚本；下载后复用应用详情的配置、账号绑定、启用和运行测试。
- 新增应用源 index v2：`apps[]` 条目包含 AppID、积分别名、根 URL、环境变量、脚本清单和 `bundle_url`；支持 `http(s)://` 与 `local://`。
- 新增 `SourceApp` 数据模型和 `Site.sourceId/sourceAppKey`；下载会创建/更新应用、脚本、空环境变量，更新时保留用户 cron/参数/启停。
- 新增 `pnpm build:app-source` / `tools/build-app-source.cjs`：把 `data/apps` 打包为 `data/app-store` 本机应用源。
- 新增 [22 应用商店与应用源](docs/22-app-store.md) 文档。
- 顶部新增北京时间、自动/手动校时和下个脚本倒计时；点击倒计时展开按时间排序的应用运行列表；Worker 定时任务使用平台时间偏移。
- 新增 `/time` 时间设置页和 `/api/v1/clock` 接口，支持 HTTP Date、时间戳、ISO 和常见 JSON 时间字段。
- 总览统计卡片可点击跳转；多应用积分改为只显示积分总数。
- 账号页新增用户筛选、签到运行日志弹窗、失败重试、订阅/取消订阅应用、表单资料填写；账号卡片显示今日运行/成功/失败统计，下方应用可收起。
- 账号页新增“扫码添加账号”：调用 YYB `/wx/qrcodeauth` 创建扫码会话，弹窗显示二维码并轮询扫码状态；授权后自动确认账号并同步到平台。
- 应用页新增应用源筛选；卡片只在“管理”按钮跳转；点击账号区块直接打开穿梭选择弹窗，支持按账号名称/OpenID 搜索并批量绑定/解绑应用账号；应用详情页也复用同一弹窗。
- 商品页支持积分+金额、商品名称搜索、仅积分/积分+金额筛选；状态筛选新增“可兑换”，按当前账号（或全部账号）的积分、库存和在售状态过滤；商品卡片保留文字详情，描述最多显示两行，点击描述打开弹窗查看完整文字详情；账号积分、库存、限购、同步时间、活动时间和小程序码保留在卡片。
- 应用详情新增右侧页面导航（应用信息/环境变量/网络配置/应用脚本/脚本文件/应用账号），点击平滑滚动并高亮当前分区；“返回”改为浏览器后退，直接打开详情页时回退到应用列表。
- 新增微信小程序包抓取脚本 `analysis/tools/wechat/fetch-mini-program.ps1`：按名称搜索、打开第一个/第 N 个结果、等待 wxapkg 下载、关闭小程序窗口并列出主包/分包/插件；支持 `-AppId` 校验和 `-SkipIfCached`。
- 接入 BLUE DASH 布鲁大师签到（`bluedash`）：code 登录、签到记录、签到、积分查询和 token 缓存；首次运行签到成功 +1 积分。
- 接入 CASETiFY（`casetify`）：登录、积分商城签到状态、签到、token 缓存；首次运行识别今日已签到。
- 接入活力伊利（`hlyili`）：微信云网关请求头、登录、积分查询、每日签到；首次运行签到成功，积分 10。
- 应用目录补充 `bluedash`、`casetify`、`hlyili`，并用新工具抓取 CASETiFY（185）、活力伊利（931）等小程序包用于分析。
- 批量抓取小程序包：新增 `fetch-batch.ps1`，按 AppID 校验并自动尝试多个搜索结果；已抓取 `ajier`、`baimazhixuan`、`ddyx`、`fafa`、`gyjj`、`haitian`、`qqhyjlb`、`gujiajiaju`、`haier`。
- 接入 `ddyx`（铛铛一下）：红包签到，已验证成功。
- 接入 `gyjj`（国乐酱酒）：签到/积分/积分商品，首次同步 12 个商品。
- 接入 `gujiajiaju`（顾家家居）：YYB 手机号授权自动注册、签到、积分，首次签到 +10 积分。
- 接入 `haitian`（海天美味馆）：手机号授权登录、签到、积分，首次 27→28 积分，同步 48 个商品。
- 接入 `qqhyjlb`（洽洽会员俱乐部）：YYB 手机号授权自动注册、签到、积分，首次签到 +1 积分，同步 5 个商品。
- 迁移 `ajier`（安吉尔）、`baimazhixuan`（白马智选）、`dks`（戴可思）、`guyu`（谷雨）、`fafa`（发发藏宝洞）、`haier`（海尔智家）脚本；分别卡在会员注册、手机号授权、签名或短信注册，脚本暂停启用，详见 `docs/23-qlscript-integration.md`。
- 新增跑通：`zbs` 签到/积分/商品 9、`longfor` 签到/珑珠 +5、`nissin` 签到/积分/商品 15、`wx_xlxyh` 签到/芯动值 +10、`fsdlb` 签到/积分 +3、`kekoukele` 签到/快乐瓶 +1、`roki` 签到/积分、`tmj` 签到/积分 +10。
- `iqoo` 同步 41 个酷币商品，签到返回 `-5004` 待查；`mfd` 需手机号绑定注册；`zhanma` 登录未返回 `f1safe`；`yingshujufeng` 登录/积分通但签到需手机号授权；`mxbc` 登录/雪王币通（830），新版包签到仍返回“请升级至最新版本”；`stokke`、`kangshifu`、`miqilin` 均为未注册。
- 修复 Worker：脚本抛出的数字业务码（如 1601、500）写入 `Run.errorCode` 前统一转成字符串，避免 Prisma 更新失败掩盖真实错误。
- 迁移 `musi`（慕思）、`nice`（纳爱斯）、`qmsd`（全棉时代）；`nice` 已用 YYB 手机号授权自动注册并签到 +5，`musi` 卡在会员 memberId，`qmsd` 仍 bind=no。
- `tslj`（谢瑞麟）新版包补上 `/api/user/decryptMobile` 手机号授权注册，首次签到 +5 积分。
- 核对 AppID：`nice.js` 是纳爱斯 `wx231879a144b5879e`，`qmsd.js`/`quanmianshidai.py` 是全棉时代 `wxdfcaa44b1aa891a7`。
- 盘点青龙脚本：`wxapp` 目录 162 个 JS、155 个主 AppID；平台 62 个应用目录覆盖 61 个主 AppID，剩余 95 个零散脚本清单见 `docs/24-remaining-ql-apps.md`。
- 新增跑通 README 之外的零散脚本：`nxdc` 奈雪签到、`rytyn` 认养一头牛签到 +3 积分、`wrn` 薇诺娜签到；均已真实登录并签到成功。
- `jdbclub` 加多宝Club 用 YYB 手机号验证自动注册会员并签到成功；`hlzj` 海澜之家、`mcyp` 名创优品登录成功但账号未注册，脚本保留并暂停。
- `zippo` 登录并签到成功；`camel` 有赞签到要求手机号授权，`xmsq` 首登依赖 QL 的 `wx_server` userinfo，二者暂停。
- `hisense_aijia` 海信爱家手机号授权登录并签到 +5 积分；`tclx_lc` 同程旅行签到 +2 里程；`thyc` 途虎提示需绑定手机号，暂停。
- `oppo` 已签（积分 2）、`rio` 已签；`qutaoka` 登录参数错误、`maopu` 需完善资料、`mobil`/`mscxh` 需先注册，均暂停。
- `jtc` 捷停车签到成功；`jlc` 嘉立创需先绑定账号、`jsb` 杰士邦需先绑定手机号，暂停。
- `xchy` 携程签到 +8 积分、`txdt` 腾讯地图金币 20（今日已签）；`xiaodangjia`、`xzyy`、`wanjiale`、`wanyazhenxuan`、`yuexihui`、`sf`、`wph` 分别卡在服务端繁忙、取码 502、注册/手机号授权/未绑定，均暂停。
- `rrk` 无在用签到实例、`shanyi` 设备已绑定其他账号、`sinsin` 签到要求手机号授权，均暂停。
- `ydyc` 优点云创签到（今日次数已用完按已签处理，积分 22500）；`txq` 未注册、`wzy` 活动结束、`smgc` 商场未注册、`szgc` legacy TLS、`trsj` 服务关闭，均暂停。
- 运行队列实时状态：`GET /dashboard` 增加 `runs.queued` / `runs.running`；Dashboard 和运行页显示运行中/排队中计数，空闲时也持续轮询（总览 2 秒、运行页 1.5 秒），确保真实运行中的任务能显示“运行中”；运行列表始终包含排队/运行中的记录，避免被最近 50 条截断；定时任务 60 秒内显示“即将运行”。
- 新增运行 SSE：`GET /api/v1/runs/stream` 推送 `run` / `log` / `ping` 事件。运行页实时追加日志和状态，不再依赖轮询；Dashboard 收到运行事件后刷新；SSE 断开时自动回退到轮询。Prisma 增加 `Run.updatedAt`、`RunLog.ts` 索引。
- 顶部倒计时接入运行状态：有任务运行时显示“运行中”（带呼吸点），排队时显示“排队 N”，并订阅 SSE 实时更新；`/clock` 返回 `active.running/queued`。
- 运行记录被删除后，运行页/账号页不再显示“运行记录不存在”：自动清除选中项和 URL 查询参数，回到列表。
- 运行页 PC 右侧详情面板改为 sticky（`top-20`、最大高度 `calc(100vh-6rem)` 内部滚动），滚动到列表下方点击运行也能直接看到详情和日志。
- 修复运行详情每 5 秒闪一下：SSE 已连接时不再重新请求详情/切换加载态，状态和日志由推送更新；列表只做 15 秒兜底刷新，SSE 断开时才回到 1.5 秒静默轮询。
- 应用卡片“脚本”统计改为可点击：进入应用详情并平滑滚动到“应用脚本”区（`#site-scripts`）；应用详情支持 hash 定位，异步加载完成后自动滚动。
- 文件编辑器改用 CodeMirror 6：JSON / JavaScript / TypeScript 使用 VS Code Dark+ 配色（关键字、字符串、数字、注释、方法、变量、类名、正则等），带行号、括号匹配、搜索、自动补全和撤销；保存逻辑不变。
- 长列表增加分页：商品、兑换记录、通知记录、运行、应用、应用商店、文件、表单、应用详情脚本文件、活动分组；筛选或切换账号后自动回到第 1 页。
- 商品/应用详情支持从 `raw.qrCodeUrl`、`site.metadata.qrCodeUrl` 或 `site.config.qrCodeUrl` 读取小程序码。
- 移除积分、抢购、脚本独立页面，相关功能由账号、应用、应用商店覆盖。
- 活动页按应用分组，强制选择账号（全局选择优先），展示当前账号的活动表单资料。
- 活动页改为紧凑列表：类型和同步时间标记在应用分组头部，不再逐行显示；应用活动分组默认收起，点击分组头展开；签到/打卡类活动从活动页过滤，避免和账号签到状态重复；脚本通过 `ctx.activities` 的 `formSchema` 定义参加表单，点击“参加”弹出表单并排队运行脚本；表单值通过 `ctx.input` 传入。
- 活动页对未解析参与接口的可参与活动增加“手动参与”入口，提示到应用内操作，并在弹窗显示应用小程序码（读取 `site.metadata.qrCodeUrl` / `site.config.qrCodeUrl`，未配置时提示补充）。
- 新增 `POST /api/v1/activities/:id/participate`；`Activity.formSchema/scriptId`、`Run.input` 数据模型。
- 新增表单配置页 `/forms`、`FormTemplate` / `AccountForm` 模型和账号表单数据 API；下拉选择字段的选项改为逐个添加/删除，不再用逗号分隔。
- 文件页增加 JS/JSON/MD/图片等文件类型着色和 VS Code 风格编辑器。
- 运行页新增应用筛选、账号名标识；手机端运行日志改为弹窗。
- 运行详情支持展开日志详情和失败返回值；`ctx.log.error(message, details)` 的第二个参数、`RunResult.details` 和错误 `options.details` 都会脱敏保存并显示。
- 执行/重试实时日志：账号页重试、一键注册打开日志弹窗后每 1.2 秒刷新并自动滚动；运行页每 1.5 秒刷新选中运行；应用脚本运行后跳转 `/runs?run=<id>` 直接显示实时输出；活动参加成功后可点“查看实时日志”。
- 创维签到：缓存 token 返回 `10011/token expired` 时正确重新登录并重试；`SKYWORTH_RSA_KEY` 支持单行、空格或转义换行格式并自动还原 PEM 换行；应用环境变量值改为单行固定高度文本框（`rows=1`、38px、内容内部滚动），可粘贴 PEM 多行私钥且不会撑高卡片。
- 新增独立 SDK 文档页 `/sdk`：快速开始、Context 一览、日志与错误详情、YYB/手机号授权、HTTP/缓存、商品/积分/订单、活动表单与 `ctx.input`、通知/产物/状态、返回值；左侧目录和导航入口，运行页改为链接到 SDK 文档。
- 修复弹窗在内部按下鼠标、拖到遮罩上松开时误关闭的问题：所有遮罩改为 `pointerdown.self` 关闭，只响应真正从遮罩开始的点击。
- 新增 `createLegacyAdapter(ctx)` 迁移适配器，支持旧青龙脚本的取码、HTTP、缓存、脱敏标签和 sleep。
- 爱裹旧衣回收：解包版本 269，补齐 `/api/user/registerCellphoneAuthCode` 注册接口；检测到未注册时不自动注册，而是在运行详情/账号页显示“一键注册”，用户点击后才通过 `ctx.yyb.getPhoneAuth()` 获取手机号授权 code 并注册。SDK 新增 `ctx.yyb.getPhoneAuth()`，`ctx.yyb.getPhoneNumber()` 现在也能解析 YYB 新版手机号授权结果；新增 `POST /api/v1/runs/:id/action` 执行一键注册等后续动作。
- 从青龙脚本接入 16 个应用：浓五的酒馆、风云再起、天牛旧衣、大参林、金巴厘、绿鼻子、五个女博士、爱玛、雀巢、华住、比亚迪海洋、爱裹、Babycare、飞鹤、好人家、创维；详见 [21 应用接入目录](docs/21-app-catalog.md)。
- 新增 `GET /api/v1/app-scripts` 与脚本页“应用脚本”总览，可跨应用查看脚本、状态、定时和上次运行。
- 应用列表显示积分别名、脚本数和绑定账号数；积分页默认隐藏没有积分数据的应用。
- 首页统计新增应用脚本数量；多应用积分按积分别名分组展示，避免把福币/巢币/奇豆等不同资产直接相加。
- 应用列表支持按名称/key/AppID/积分别名搜索，并显示脚本数、账号数。
- 文档新增 [20 脚本开发指南](docs/20-script-development-guide.md)、`examples/app-script/`。
- 三福兑换：默认预检余额、商品状态、时间段、库存；参数加 `--confirm` 才提交兑换。
- 积分页展示每个应用账号的积分余额（按应用自定义名称）、即将过期、截止日期和同步时间。
- 商品页展示商品/券、积分价格、库存、限购、状态、活动时间和同步时间。
- 前端状态中文化：账号、运行、网络模式、应用状态。
- 项目设计文档：总设计、产品范围、架构、数据模型、脚本系统、界面、网络策略、项目结构、实现计划、开源治理、API 设计、配置说明。
- 小程序分析目录：解包工具、模板、三福会员中心接口/积分/商品/活动/加密文档。
- 脚本结构：一功能一脚本 + 公共模块。
- 网络策略：应用级根 URL、白名单/不限制、SDK `ctx.http`。
- 开源文件：README、CONTRIBUTING、SECURITY、LICENSE、Issue/PR 模板。
- 统一运行队列：所有手动/活动/商品/任务/重跑/操作 Run 走 `QueueService.enqueue()`，返回排队序号、前方数量、是否立即开始和预计开始时间；立即执行的 Run 直接进入 `starting` 并由 Worker 认领。
- 队列配置 `queue.config`：全局同时执行数、单账号并发、单应用并发、执行超时、最大排队数量；设置页可修改，运行页显示实时队列。
- 执行超时默认 2 分钟；应用可设置自己的超时时间，留空使用系统值。
- 微信账号新增 `timeOffsetMinutes` 执行偏移：新账号默认按当前账号数量顺延（第一个为 0），可在账号页修改；计划任务通过 `Run.notBefore` 延迟执行，不改 `SiteScript.nextRunAt` 和页面计划时间。
- Worker 支持多 Run 并发、按账号/应用并发限制、`notBefore` 到点执行；队列已满的计划 Run 标记为 `skipped`（`queue_full`）。
- 运行详情显示实时排队位置、前方数量、并发上限和预计开始时间。
- 应用新增注册状态字段：`unknown / none / auto / one_click / manual` 和注册说明；应用卡片、详情显示标签，应用信息里可编辑；新增 [25 应用注册状态与手动注册清单](docs/25-registration-status.md)。
- 飞鹤会员签到改用新版 `POST /api/member/signin/sign` + `GET /api/member/signin/getSignInfo`，实测签到成功（+1 积分）并启用脚本。
- 谷雨、安吉尔、白马智选手动注册后签到成功并启用脚本；注册要求分别为“勾选协议”“勾选协议+绑定手机号”“填写额外表单”，已记录在应用注册说明和 `docs/25-registration-status.md`。
- 一键注册支持弹窗表单：脚本可通过 `ctx.manualRequired` 的 `details.formSchema` 声明必填字段，运行详情和账号页会弹出注册表单，提交值通过 `ctx.input` 传给注册 Run；骆驼、嘉立创手动注册后验证成功并启用，海澜之家当前账号仍为游客、保持停用。
- 批量复测手动注册应用：毛铺、名创优品、玛氏、善羿、sinsin、途虎、万家乐、丸丫甄选、唯品会、海尔、发发藏宝洞、戴可思签到成功并启用；杰士邦、麦富迪、美孚、顺丰、上美广场仍提示未注册/未绑定，汤星球缺少活动 ID，米其林分享接口全部失败。
- 米其林分享任务不再把“成功 0 次、失败 10 次”判为成功，全部失败时返回失败并停用脚本。
- 麦富迪按最新小程序（507）对齐：登录不再依赖 `memberId`，改用 `authorizeV2` 的 `status/phone/accessToken`；`queryByMemberId`、`continuous-days`、`member/sign` 均改为 `X-Token` 鉴权，实测签到成功并启用。
- 顺丰按最新小程序（749）对齐：新增 H5 会话 Cookie 获取，签到改为 `integralSignV2Service~sign`（`{tab:2}`）；脚本 HTTP 响应新增 `setCookies`，解决多条 `Set-Cookie` 只保留最后一条的问题；已实际签到成功并启用。
- 杰士邦改用新版有赞店铺 AppID `wxacda8953c4c431bc`：`wscshop/weapp/authorize.json` 登录 + `wscump/checkin/checkinV2.json` 签到，旧 `wx5966681b4a895dee` 脚本已替换；当前账号已登录并签到成功。
- 上美广场改用新版单商场 AppID `wxd63e2335d44317ea`：`mini.isanme.cn` 的 `User/getToken` + `Activity/userSignDays` + `Activity/SignToday`，旧 5 个 MallID 脚本已替换；当前账号已签到并启用。
- 最新包核查结论：汤星球签到活动 `statusFlag=2` 已结束；米其林每日分享任务已从最新小程序移除；美孚仍要求 `need_improve_user_info=0`，当前账号资料未完善；海澜之家找到新版包 `wx3c0de42fb467063e` 待接入。

### Changed

- 时间设置和顶部时钟默认使用本地时区：新建脚本/任务默认取服务器或浏览器本地时区，时间同步里没有时区的日期按服务器本地时间解析，不再强制 `Asia/Shanghai`。
- 定位从公开多用户平台收敛为自托管、开源、单实例。
- 技术栈确定为 NestJS + Vue 3 + TailwindCSS + PostgreSQL + pg-boss。
- 脚本运行时确定为 Node worker_threads + vm；官方源可依赖，custom 禁用 dependencies/require。

### Fixed

- 飞鹤会员旧版 `taskDetail` / `completeTask` 返回空任务且 `tofinish` 流程不适用于签到，改用新版签到接口后恢复正常。
- 设置页“当前队列”状态块改为与输入框相同的字段结构，和左侧“最大排队数量”等输入框垂直对齐。
- 环境变量值为空时加密存储后无法读取（`invalid encrypted value`），现在允许空值并在 UI 中正常展示。
- 运行日志自动脱敏 11 位手机号和 JWT，敏感字段（token/cookie/session/phone/openid 等）在结构化日志中统一替换为 `***`。

- 前端 API 封装：无 body 的 POST/PATCH（同步账号、刷新、重跑、登出）不再错误设置 `Content-Type: application/json`。
- 开发态改用 `tsc --watch + node --watch`，避免 tsx/esbuild 不生成 NestJS DI 元数据。
- YYB 账号同步兼容 `data.items` 包装和 Unix 秒 `updated_at`。
