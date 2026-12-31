# 小高学三副 · APK → iOS (IPA) 交接总结

> 本文件用于「开启新对话后继续」：读完本文即可接手。

---

## 一、任务是什么

把安卓 APK `小高学三副_1.0.apk`（486 MB）改成 iOS 的 IPA。

## 二、原 APK 是什么

| 项 | 值 |
|---|---|
| 包名 | `com.sanfu.questions` |
| 版本 | 1.0（versionCode 1），minSdk 21 / targetSdk 34 |
| 结构 | **WebView 壳**：`classes.dex` 只有 46 KB，业务全在 `assets/` |
| 前端 | `index.html`(108 KB 单文件 CSS+HTML) + `app.js`(445 KB) + `xt.js`/`notice.js`/`lan.js`/`reader.js`/`reader_ext.js`/`autobak.js`/`comments.js`/`yesterday.js`/`patch.js`/`accfix.js` |
| 数据 | `assets/data/` 28 MB，16900 题（5 科），`assets/images/` 2937 张图 458 MB |
| 其它 | `assets/ocr/` 600+ 个 json、`assets/pdfjs/`、`assets/font_pdf.ttf` |

## 三、依赖的 5 个 Android 原生桥（移植的核心）

| JS 对象 | 方法 | 用途 |
|---|---|---|
| `AndroidFile` | `saveText` / `saveTextOverwrite` / `readText` / `saveBytes` / `saveBgColor` / `listBackups` | 备份导出到 Download、读取备份 |
| `AndroidTTS` | `available` / `speak` / `stop` / `setStatusBar` | 朗读、状态栏颜色 |
| `AndroidPdf` | `available` / `root` / `readBase64` / `sizeOf` / `back` / `copyText` | 教材 PDF 阅读（APK 里实际没打包 PDF） |
| `AndroidLan` | `devId` / `regRead` / `regWrite` / `info` / `start` / `stop` / `peers` / `entries` / `publish` / `collect` / `addPeer` / `dropPeers` | 局域网共享、设备指纹、跨卸载持久化 |
| `AndroidHttp` | `postStart` / `poll` | AI 助手请求绕 CORS |

## 四、已完成的工作

### 4.1 上一轮（暗色主题 + 布局修复）

已交付 `/sdcard/MT2/apks/小高学三副_1.0_fixed.apk`（已安装到本机）：

- 修复「我的」页面 HTML 结构损坏（`朗读语音` 空块少闭合标签）
- 37 处 `color-mix()` → 静态变量/rgba（WebView 91 不支持）
- 4 套主题新增 `--on-brand/--on-ok/--on-bad/--on-fill`（按对比度自动选字色）
- 热力图空格、考试卡渐变、笔记导出按钮、章节行副标题等布局修复
- 用原签名证书（AOSP testkey）重签 v1+v2，可覆盖安装

### 4.2 本轮（APK → iOS 工程）

完整工程已生成在 **`/sdcard/XiaoGaoSanFu_iOS/`**（503 MB）。

```
XiaoGaoSanFu_iOS/
├── README.md                       # 工程说明（含差异表）
├── build_ipa.sh                    # macOS 一键构建未签名 IPA
├── .github/workflows/ios-build.yml # GitHub Actions 云端出 IPA
├── XiaoGaoSanFu/                   # Xcode target
│   ├── AppDelegate.swift           # 预建 Documents/Downloads
│   ├── SceneDelegate.swift
│   ├── WebViewController.swift     # WKWebView + prompt 同步桥 + LocalServer 启动
│   ├── Bridge.swift                # 5 个桥的 Swift 实现（356 行）
│   ├── LocalServer.swift           # 环回 HTTP 服务（Network.framework，131 行）
│   ├── LanServer.swift             # 局域网共享服务（/ping /pull /publish，392 行）
│   ├── Info.plist                  # 竖屏、ATS 放行、显示名「小高学三副」
│   ├── Assets.xcassets/            # AppIcon(1024) + LaunchBg(浅/深)
│   └── www/                        # 从 APK assets/ 同步的全部前端资源
├── XiaoGaoSanFu.xcodeproj/         # project.pbxproj + 共享 scheme
└── tools/
    ├── sync_assets.py              # APK → www/ 并打 iOS 补丁
    ├── gen_xcodeproj.py            # 生成 pbxproj（不依赖 XcodeGen）
    └── build_ipa.sh                # 同 build_ipa.sh
```

### 4.3 关键技术决策

1. **同步桥**：Android `@JavascriptInterface` 同步返回，WKWebView messageHandler 是异步的。
   用 **prompt 拦截**：JS 调 `window.prompt('__IOSBRIDGE__cmd\u001f[args]')`，
   Swift 在 `webView(_:runJavaScriptTextInputPanelWithPrompt:...)` 里同步返回。
   → `app.js`/`notice.js`/`lan.js`/`reader.js` **一行未改**。

2. **LocalServer**：iOS 的 `file://` 源下 localStorage 会抛错、fetch 受限。
   起 `127.0.0.1` 环回 HTTP 服务把 `www/` 映射出去，WebView 加载
   `http://127.0.0.1:<port>/index.html`，行为对齐 Android WebView。
   端口拿不到时回退 `loadFileURL`。

3. **设备指纹**：`notice.js` 优先 `AndroidLan.devId()` → iOS 用
   `identifierForVendor` 前 12 位，存 Keychain，重装不变，卡密绑机逻辑成立。

4. **首次启动**：`AppDelegate` 预建 `Documents/Downloads`；`localStorage` 为空时
   首帧主题默认 `green`（原逻辑）；`notice.js` 的 `runGate` 早已被 patch 成直接 return，
   不会弹授权门。

5. **状态栏**：`setStatusBar` 不再改 `overrideUserInterfaceStyle`（会连带把
   WKWebView 内的 `prefers-color-scheme` 一起翻掉），改为回调 VC 的
   `preferredStatusBarStyle`（`.darkContent` / `.lightContent`）。

### 4.4 已做的校验

- `project.pbxproj`：括号配平（38/38、19/19）、28 个 UUID 全部有定义
- 5 个 Swift 文件：去字符串/注释后括号全配平
- `Info.plist`：plistlib 可解析，17 个 key
- `Assets.xcassets` 三个 Contents.json 均可解析
- `ios-bridge.js` / `app.js`：`node --check` 通过
- `www/index.html`：已插 `ios-bridge.js`，`color-mix` 归零，`on-brand` 21 处

## 五、还差什么（下一步）

### 必做

1. **在 macOS 上跑一次 xcodebuild**——安卓设备上无法编译 Mach-O，这是唯一
   未完成的一步。两条路：
   - 本地 Mac：`cd /sdcard/XiaoGaoSanFu_iOS && bash build_ipa.sh`
   - GitHub Actions：把目录推到仓库，手动触发 `Build Unsigned IPA`
2. 产物 `XiaoGaoSanFu.ipa`（未签名）用 Sideloadly / AltStore / TrollStore 自签安装。

### 可选改进

- ~~局域网共享~~：**已完成**。`LanServer.swift` 用 NWListener 起 HTTP 服务，
  端口 38080–38119，实现 `/ping` `/pull` `/publish` 三个端点，与 Android 版契约一致。
  `Bridge.swift` 的 `AndroidLan.*` 已全部接到 `LanServer.shared`。
  Info.plist 已加 `NSLocalNetworkUsageDescription` + `NSBonjourServices`。
- **PDF 教材**：APK 里没打包 PDF，iOS 版需用户自己把 PDF 放进 `Documents/`。
- **包名**：默认 `com.xiaogao.sanfu`，自签时改成自己唯一的 Bundle ID。
- **Git 体积**：`www/` 503 MB，已配 `.gitattributes`（LFS），
  不想提交可用 `sync_assets.py` 现场生成。

## 六、关键文件位置

| 路径 | 说明 |
|---|---|
| `/sdcard/XiaoGaoSanFu_iOS/` | **完整 iOS 工程（交付物）** |
| `/sdcard/MT2/apks/小高学三副_1.0.apk` | 原始 APK（含上轮修复） |
| `/sdcard/xg_fix2/` | 上轮的打包/签名脚本（pack.py / sign.py / final.py / verify.py） |
| `/sdcard/MT2/apks/小高学三副_1.0_fixed.apk` | 上轮修好的 APK（已装） |
| 聊天输出目录 `work/assets/` | 上轮解包的前端源码 |
| 聊天输出目录 `ios/` | 本轮工程源（同 `/sdcard/XiaoGaoSanFu_iOS/`） |

## 七、如何「开启新对话继续」

新对话里直接说：

> 读 `/sdcard/XiaoGaoSanFu_iOS/README.md` 和 `/sdcard/小高学三副_APK转IPA_交接总结.md`，
> 继续把 iOS 工程编译成 IPA。

如果拿到的是 Mac 环境，直接跑 `bash build_ipa.sh`；
如果是云端，推 GitHub 后触发 Actions。
