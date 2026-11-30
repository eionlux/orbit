# Orbit · API Trading Terminal

一个 **Flutter 自用第三方 OKX 客户端**（当前主线 Android）：只用 OKX API Key / Secret / Passphrase，即可查看全市场行情、管理资产与持仓、交易现货（含杠杆）与永续合约。无后端、无账号体系，所有私有请求在本机签名后直发 OKX。Windows 端已停止建设。

![Orbit 首页](docs/home_window.png)

![Orbit 行情](docs/market_window.png)

![Orbit 交易](docs/trade_window.png)

## 液态玻璃渲染（vendored，不是 pub 依赖）

Orbit 的玻璃不是 `BackdropFilter`，也不是 Flutter 官方组件，而是把
[whynotmake-it/liquid_glass_renderer](https://github.com/whynotmake-it/liquid_glass_renderer)（MIT）
以源码形式接入：

- `lib/ui/glass/liquid_glass.dart`
- `lib/ui/glass/liquid_glass_capture.dart`（前者的 `part`）
- `shaders/liquid_glass.frag`（591 行，`#version 460`，由 `pubspec.yaml` 的 `flutter: shaders:` 打包）
- `lib/ui/glass/glass_nav_bar.dart`（Dock，已改为 Orbit 四 Tab：首页 / 持仓 / 行情 / 交易）

管线与 Wisebook 一致：每个 pane 是一个 `Layer`；`LiquidGlassHost` 在 `addToScene()` 里按层级抓取 pane 身后的内容，重放进离屏 atlas，再由 fragment shader 采样、按边缘法线偏移 UV 做折射。玻璃叠玻璃自动分级；未变化的 band 复用上一帧 atlas。Skia / Windows / Web 上 `ui.ImageFilter.isShaderFilterSupported == false`，自动降级为磨砂（有 blur/tint，无折射）；Impeller（Android）才有折射。

Dock 的 z 序就是 API：滑块透镜 `_GlassLens` 画在图标/文字之后，所以图标先被重进 atlas，透镜滑过时连图标一起弯、一起色散。`GlassNavBar` 保留了 `_DockLayout + _Spring + _PressTransform`，位置由 `AnimatedBuilder` 驱动，不重建 widget 树。

极光背景按 2 秒一步低频漂移，而不是挂 vsync 连续动画：`OrbitBackground` 每重绘一次都会让 Host 的 atlas 失效，连续动画等于每帧重新模糊整屏。静止时 atlas 可以复用，交互/滚动时才按需重建。

玻璃范围：`GlassPanel`、圆形图标按钮、Chip、Segmented、输入框、开关、底部弹层与 Dock 均走这套引擎；原生渐变按钮仍作为实色强调层。`LiquidGlassHost` 只挂一次（`MaterialApp.builder`），没有嵌套 host。工程内已没有业务侧 `BackdropFilter`：启动页改成不透明 scrim，Dock 的非玻璃兜底也不再做 backdrop 模糊，避免和引擎的离屏 atlas 重复抓取。

### Android / Impeller 实拍

已在 `23116PN5BC`（1440×3200）通过无线 ADB 安装 Release APK 并实测。日志确认 `Using the Impeller rendering backend (Vulkan)`；行情/交易面板、Dock 透镜与设置页都出现了真实折射和边缘色散，不是 Windows 的磨砂降级。

![Android 行情](docs/android_market.jpg)

![Android 交易](docs/android_trade.jpg)

![Android 设置](docs/android_settings.jpg)

![Android 持仓](docs/android_positions.jpg)

## 已完成功能

### 首页
- API 未绑定时的引导卡片；绑定后显示总资产、24h 估算盈亏、账户模式、可用保证金
- 隐藏金额、刷新、全部资产弹层
- 资产分布环形图、余额列表、持仓 / 当前委托 / 最近成交
- 「市场脉搏」主流币横滑行情卡；无网络时显示可读的错误提示

### 行情
- 现货 / 永续切换，覆盖 OKX 全部 `SPOT` 与 `SWAP` 交易对（以接口返回为准）
- 搜索、成交额 / 涨幅 / 跌幅排序、USDT / USDC / BTC 等计价筛选
- 领涨三卡、虚拟化行情列表（整块玻璃面板，避免逐行模糊造成 GPU 压力）
- 行情详情：价格、24h 高低 / 额 / 量、自绘 K 线（蜡烛 + MA7 / MA25 + 成交量 + 十字光标 + 最新价标）、实时盘口、合约规格、快捷买入 / 卖出

### 持仓（首页右侧 Tab）
- 汇总面板：未实现盈亏合计（USDT）、仓位数、保证金合计
- 每仓一张玻璃卡：交易对 / 类型（永续 / 杠杆）、多空与杠杆徽章、未实现盈亏与收益率、持仓数量、开仓均价、标记价（本地行情）、强平价、保证金与全仓 / 逐仓
- 一键平仓：按 `posSide` 映射方向跳转交易页（MARGIN 仓自动带上杠杆模式）
- 未绑定密钥显示绑定引导；空仓 / 错误各有独立状态

### 交易
- 现货 / 永续；全 USDT 交易对选择弹层 + 搜索
- 15m 迷你 K 线、可点击填价的盘口
- 买入 / 卖出、开多 / 开空侧切换；限价 / 市价；USDT / 币本位
- **现货杠杆（MARGIN）**：现货页「杠杆交易」开关，开启后支持全仓 / 逐仓与 1 / 2 / 3 / 5 / 10x；购买力按 `可用保证金 × 杠杆` 估算（含借币），下单 `tdMode=cross/isolated`，借币由 OKX 自动处理；杠杆卖出不再检查现货余额
- 25% / 50% / 75% / 100% 快捷仓位
- 合约杠杆 1 / 3 / 5 / 10 / 20 / 50x，下单前同步 OKX；杠杆设置失败会打印 sCode 便于排查（不含密钥）
- 下单确认玻璃弹层、成功 / 失败提示、当前交易对委托撤单

### 设置
- API Key / Secret / Passphrase：输入框**不预填已存密钥**，保存成功后立即清空；面板顶部显示「已绑定 掩码 · AES-256 加密存储」横幅
- 测试连接：字段留空时直接测试已保存（加密）的密钥
- **应用解锁密码**（可选）：开启后主密钥改用「密码 + 设备指纹」派生密钥包裹，启动进入全屏解锁层
- 主站 `www.okx.com` / 备用官方域名 `okx.com`
- 模拟盘开关（`x-simulated-trading: 1`）
- **网络代理**：自动读取 Windows 系统代理（Clash 等），支持手动代理覆盖
- 安全须知与关于

## 安全模型（API 密钥加密模块）

密钥明文**不落盘、不驻留内存、不打日志**：

1. **主密钥**：随机 32 字节，存 `flutter_secure_storage`（Android `encryptedSharedPreferences`，底层 Keystore）。
2. **数据密钥**：`PBKDF2-HMAC-SHA256(主密钥, 随机 salt, 120000 次)` 派生 AES-256 密钥，**只存内存**。
3. **密文**：apiKey / secret / passphrase 三字段各自随机 IV，`AES-256-CBC + PKCS7` 加密后 base64 存 Hive（box `orbit_vault`，连同 IV、salt、掩码）。
4. **按需解密**：每次私有请求通过 `credentialProvider` 现解密，字节缓冲用后清零（Dart String 不可擦除，已在代码注释说明边界）。
5. **解锁密码模式**（可选）：`PBKDF2(密码 + '|' + 设备指纹, 150000 次)` 包裹主密钥存 Hive，同时从 secure storage 删除明文主密钥；启动 `locked=true`，需解锁后才能签名请求。设备指纹 Android 取 `brand|manufacturer|model|device|product`。
6. **旧方案迁移**：启动时自动把旧 DPAPI / Keystore 存储的密钥迁移到新加密库并删除旧条目。
7. **混淆**：Release APK 使用 `--obfuscate --split-debug-info=build\symbols` 构建，符号表仅留本机。仅自用，不对外分发。

私有接口使用本地 HMAC-SHA256 签名；请求头 `OK-ACCESS-KEY / SIGN / TIMESTAMP / PASSPHRASE`，模拟盘额外带 `x-simulated-trading: 1`。
建议在 OKX 创建 API Key 时只勾选「读取」与「交易」，**不要开通提币**，并绑定 IP 白名单。

![手势解锁](docs/v8_lock.png)

解锁层支持九宫格手势；忘记手势时可用升级前设置的原密码解锁，或清空本机密钥后重新绑定（不会影响 OKX 账户本身）。

## 网络说明（重要）

OKX 官方 API 域名只有：

- 全球站：`https://www.okx.com`，备用官方域名 `https://okx.com`
- EEA：`https://eea.okx.com`（仅 EEA 账号）
- 美国：`https://us.okx.com`（仅美国账号）

经实测，在中国大陆普通宽带上：

- `www.okx.com` 会被解析到 `169.254.0.2`（DNS 污染），即使改用 `1.1.1.1` 取得真实 Cloudflare IP，TLS 仍被重置；
- `okx.com` 能解析到真实 IP，但 TLS 同样被重置；
- `okx.cn` **不是 OKX 官方站点**（返回 Database Error），不能用于 API，否则密钥有泄露风险。

OKX 官方自 2021 年起不向中国大陆提供服务，官网在大陆无法访问、App 已从大陆应用商店下架。手机 App 在没有代理时能使用，通常是 App 内置网络通道 / HTTPDNS / QUIC 等私有链路，这不是公开 REST API，第三方客户端无法复用。

因此 Orbit 的网络策略是：

1. 优先自动跟随系统代理（设置页可查看检测结果）；
2. 可手动填写 `127.0.0.1:7890` 之类的 HTTP 代理；
3. **绝不接入任何非官方“国内镜像 / 中转域名”**，避免 API Key、Secret、Passphrase 被第三方截获。

如果当前网络无法直连 OKX，行情与账户会显示连接失败；这是网络可达性问题，不是币种或接口代码问题。

## 性能（真机实测）

在 `23116PN5BC`（1440×3200、120Hz、Impeller/Vulkan）上用 `SchedulerBinding.addTimingsCallback` 统计超 20ms 的帧，滑动行情列表 10 次：

| 配置 | 超预算帧 | raster 中位数 | raster p90 |
| --- | --- | --- | --- |
| 默认 ultra | 1751 | 14.1 ms | 17.3 ms |
| standard | 164 | 9.1 ms | 10.4 ms |

结论：**UI 线程（build）只占 1–3 ms，瓶颈全在 GPU 光栅化**——液态玻璃每帧重抓整屏 picture、再跑折射/色散 shader。两项改动落地：

1. `LiquidGlassQuality.standard` 成为默认（去掉 haze 与 dispersion，暗色系下只剩很淡的边缘色偏），光栅时间降 35%、超预算帧降 91%。
2. `_LiquidGlassHostLayer.addToScene` 改为**隔帧抓取**：模糊后的玻璃内容晚一帧几乎不可见，但整屏 picture 光栅化成本减半。

尝试过但放弃：滚动时动态切 quality——每次切换都要重建整屏 atlas，实测反而从 9.1 ms 回退到 13.8 ms。极光背景本来就已是 2 秒一步 + `RepaintBoundary`，不是瓶颈。

## 运行 / 构建

环境：Flutter 3.44.9 / Dart 3.12.2。

```powershell
cd orbit
flutter pub get
flutter analyze
flutter test
flutter build apk --release --obfuscate --split-debug-info=build\symbols
```

Windows 端已停止建设（保留源码，不再随版本构建）。

Android 安装包：

```text
build\app\outputs\flutter-apk\app-release.apk
```

`android/gradle.properties` 已关闭 Kotlin 增量缓存（`kotlin.incremental=false`、
`kotlin.incremental.useClasspathSnapshot=false`）。当 Pub cache 与工程不在同一盘符时，
不关会在 `shared_preferences_android:compileReleaseKotlin` 阶段报
`Could not close incremental caches`。

窗口按手机比例设计（逻辑尺寸 540 × 940），桌面端居中显示。启动时不再等待行情接口：
`SettingsStore.load()` 完成后立即进入主界面，`MarketStore.init()` 在后台跑，首页和行情页
各自显示骨架屏/错误态，网络被墙时不会卡在启动页。

## 目录

```text
lib/
  main.dart / app.dart / app_state.dart
  core/        format、theme、glass、background
  data/        models、okx_client、settings_store、market_store、
               account_store、api_vault（AES-256 加密库）、secret_vault（旧方案，仅迁移用）、system_proxy
  ui/glass/    liquid_glass、liquid_glass_capture、glass_nav_bar
  features/
    shell.dart  四 Tab + 解锁层
    home/home_page.dart
    positions/positions_page.dart
    markets/    markets_page、market_detail_page、candle_chart、sparkline
    trade/      trade_page、order_book
    settings/   settings_page
test/
  widget_test.dart          价格 / 百分比 / 数量格式化
  settings_layout_test.dart 540×940 设置页布局
  liquid_glass_host_test.dart 玻璃宿主抓取验证
  api_vault_crypto_test.dart  PBKDF2 / AES-CBC 往返与错误密钥拒绝
  positions_page_test.dart    持仓页未绑定空态
shaders/
  liquid_glass.frag
```

## 液态玻璃已知边界

- Windows 是 Skia：只有磨砂降级，**看不到折射**；要看折射需要 Android/Impeller。
- 一个 pane 只能被一个 `LiquidGlassHost` 包住，Orbit 只在 `MaterialApp.builder` 挂了一个 host。
- 离屏快照/分享请用 `LiquidGlass.withoutPanes(...)`，否则 pane 无背景可取，会变成平色。
- 路由淡入淡出用 `LiquidGlassFade`，模态遮罩用 `LiquidGlassVeil`；当前底部弹层仍使用系统 barrier，遮罩本身会进入玻璃的 capture。
- 改折射观感只改 `LiquidGlassStyle` 的 `refraction / bevel / dispersion` 与 shader 的 `uOptics`；不要改 `_snapshot` 的 atlas 逻辑。

## 已知限制

- 当前不包含后端；OKX 若限制所在地区，客户端无法绕过官方服务范围。
- 行情使用 REST 轮询（约 5 秒），未接 WebSocket；下单与撤单为 REST。
- 杠杆只支持逐仓 / 全仓中当前账户模式允许的档位；不同交易对的最大杠杆以 OKX 返回为准。
- 尚未实现改单、止盈止损、批量撤单、历史订单分页、K 线周期切换（当前详情页 1H、交易页 15m）。
- Android Release APK（混淆）已在 `23116PN5BC` 安装实测：Impeller 折射、四 Tab Dock、持仓页、密钥加密迁移与按需解密签名均通过；现货杠杆下单链路待真实成交确认。
- Windows / Android 仍使用 Flutter 默认应用图标。
