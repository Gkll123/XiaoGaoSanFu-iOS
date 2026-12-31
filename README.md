# 小高学三副 · iOS (IPA)

把 Android APK（WebView 壳）移植成 iOS App 的完整工程。

## 工程结构

```
ios/
├── XiaoGaoSanFu/                 # Xcode target
│   ├── AppDelegate.swift         # 启动、预建 Documents/Downloads
│   ├── SceneDelegate.swift       # 窗口
│   ├── WebViewController.swift   # WKWebView + prompt 同步桥 + 本地 HTTP 服务
│   ├── Bridge.swift              # 5 个 Android 桥的 Swift 实现
│   ├── LocalServer.swift         # 环回 HTTP 服务（解决 file:// 下 localStorage 被禁）
│   ├── LanServer.swift           # 局域网共享服务（/ping /pull /publish）
│   ├── Info.plist
│   ├── Assets.xcassets/          # AppIcon + LaunchBg
│   └── www/                      # 从 APK assets/ 同步过来的全部前端资源（≈500 MB）
├── XiaoGaoSanFu.xcodeproj/
├── tools/
│   ├── sync_assets.py            # 从 APK 抽 assets/ → www/，并打 iOS 补丁
│   ├── gen_xcodeproj.py          # 生成 project.pbxproj（无需 XcodeGen）
│   └── build_ipa.sh              # 本机 macOS 一键构建未签名 IPA
└── .github/workflows/ios-build.yml  # 云端 macOS 自动出 IPA
```

## 关键改造点

### 1. 5 个 Android 原生桥 → Swift

| JS 对象 | 方法 | iOS 实现 |
|---|---|---|
| `AndroidFile` | saveText / saveTextOverwrite / readText / saveBytes / saveBgColor / listBackups | `Documents/Downloads` 读写，JSON 列表带 name/path/time/size |
| `AndroidTTS` | available / speak / stop / setStatusBar | `AVSpeechSynthesizer`（zh-CN），播完回调 `window.__ttsEnded()` |
| `AndroidPdf` | available / root / readBase64 / sizeOf / back / copyText | 读 Documents 下的 PDF → base64；`UIPasteboard` |
| `AndroidLan` | devId / regRead / regWrite / info / start / stop / peers / entries / publish / collect | `identifierForVendor` 前 12 位（存 Keychain，重装不丢）；局域网共享走 `LanServer.swift`（NWListener，端口 38080-38119） |
| `AndroidHttp` | postStart / poll | `URLSession` 异步请求，结果缓存在 `httpResult` 供轮询 |

### 2. 同步调用怎么保持

Android 的 `@JavascriptInterface` 是同步返回的，WKWebView 的 `messageHandler` 是异步的。
这里用 **prompt 拦截** 做同步通道：

```js
window.prompt('__IOSBRIDGE__AndroidFile.saveText\u001f["a.json","{}"]')
```

Swift 在 `webView(_:runJavaScriptTextInputPanelWithPrompt:...)` 里同步返回字符串，
所以 `app.js` / `notice.js` / `lan.js` / `reader.js` 一行都不用改。

### 3. 为什么要有 LocalServer

iOS 的 `file://` 源下 `localStorage` 经常直接抛错、`fetch` 也受限；Android WebView 上这些是开着的。
所以在 App 内起一个 `127.0.0.1` 的环回 HTTP 服务，把 `www/` 映射出去，WebView 加载
`http://127.0.0.1:<port>/index.html`，行为就和 Android 一致了。

### 4. 设备指纹

`notice.js` 优先用 `AndroidLan.devId()`。iOS 上换成 `identifierForVendor` 前 12 位，
存 Keychain，卸载重装不变，卡密绑机逻辑继续成立。

### 5. 首次启动

- `AppDelegate` 预建 `Documents/Downloads`，保证首次导出备份就能成功。
- `localStorage` 为空时 `index.html` 首帧主题默认 `green`（原逻辑已如此）。
- 首次启动不弹授权门（原 `notice.js` 里 `runGate` 已被 patch 成直接 return）。

## 构建

### 方式 A：本地 macOS

```bash
cd ios
APK_PATH=/path/to/小高学三副_1.0.apk python3 tools/sync_assets.py "$APK_PATH"
bash tools/build_ipa.sh
# 产物：build/XiaoGaoSanFu.ipa（未签名）
```

### 方式 B：GitHub Actions（无需 Mac）

1. 把 `ios/` 整个目录推到 GitHub 仓库（`www/` 要一起提交，或改 workflow 从 release 下载 APK 再同步）。
2. Actions 里手动触发 `Build Unsigned IPA`。
3. 在 Artifacts 里下载 `XiaoGaoSanFu-unsigned-ipa`。

### 安装

未签名 IPA 用 **Sideloadly / AltStore / TrollStore** 自签安装（免费 Apple ID，7 天有效）。
有开发者证书的话，在 Xcode 里把 `PRODUCT_BUNDLE_IDENTIFIER` 改成自己的，
选 Team 后 `Product → Archive → Distribute`。

## 已知差异（iOS vs Android）

| 功能 | iOS 状态 |
|---|---|
| 刷题 / 题库 / 错题 / 考试 / 笔记 / 统计 | ✅ 完全一致 |
| 备份导出导入 | ✅ 走 Documents/Downloads |
| 朗读（TTS） | ✅ AVSpeechSynthesizer |
| PDF 教材阅读 | ✅ 需把 PDF 放进 Documents（APK 里本来就没打包 PDF） |
| AI 助手 | ✅ 走 AndroidHttp → URLSession |
| 局域网共享 | ✅ LanServer.swift（/ping /pull /publish，端口 38080-38119） |
| 卡密授权 | ✅ 设备指纹改用 identifierForVendor |
| 状态栏颜色 | ✅ 跟随主题 |

## 注意

- `XiaoGaoSanFu/www/` 有 ~500 MB（2937 张题图 + 题库 JS），提交 Git 时建议用 Git LFS。
- `PRODUCT_BUNDLE_IDENTIFIER` 默认 `com.xiaogao.sanfu`，自签时改成自己唯一的 ID。
- 构建需要 Xcode 15+ / iOS 14+ 部署目标。
