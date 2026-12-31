import UIKit
import WebKit

final class WebViewController: UIViewController, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler {

    private var webView: WKWebView!
    private let bridge = JSBridge()
    private var server: LocalServer?
    private var started = false

    override func viewDidLoad() {
        super.viewDidLoad()

        let cfg = WKWebViewConfiguration()
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = true

        // 注入 iOS 版同步桥（见 www/ios-bridge.js）
        if let url = Bundle.main.url(forResource: "ios-bridge", withExtension: "js"),
           let js = try? String(contentsOf: url, encoding: .utf8) {
            let script = WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: false)
            cfg.userContentController.addUserScript(script)
        }

        webView = WKWebView(frame: view.bounds, configuration: cfg)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.uiDelegate = self
        webView.navigationDelegate = self
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.isOpaque = false
        webView.backgroundColor = .clear

        bridge.webView = webView
        bridge.window = view.window
        bridge.statusBarDidChange = { [weak self] lightBg in
            self?.setNeedsStatusBarAppearanceUpdate()
        }

        view.addSubview(webView)

        // 起一个环回 HTTP 服务把 www/ 暴露出去：iOS 上 file:// 源会禁用
        // localStorage / fetch / XHR，而 app.js 完全依赖它们。
        guard let www = Bundle.main.url(forResource: "www", withExtension: nil) else {
            webView.loadHTMLString("<h1>www 资源缺失</h1>", baseURL: nil)
            return
        }
        let srv = LocalServer(root: www)
        server = srv
        srv.start { [weak self] port in
            guard let self = self else { return }
            if port > 0 {
                let u = URL(string: "http://127.0.0.1:\(port)/index.html")!
                self.webView.load(URLRequest(url: u))
            } else {
                // 端口拿不到就退回 file://（功能会受限，但至少能打开）
                let u = www.appendingPathComponent("index.html")
                self.webView.loadFileURL(u, allowingReadAccessTo: www)
            }
        }
    }

    override var preferredStatusBarStyle: UIStatusBarStyle {
        // statusBarLightBg = 浅色底（青瓷/米白），需要深色文字
        return bridge.statusBarLightBg ? .darkContent : .lightContent
    }

    // MARK: - 同步桥：拦截 prompt

    func webView(_ webView: WKWebView,
                 runJavaScriptTextInputPanelWithPrompt prompt: String,
                 defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (String?) -> Void) {
        if prompt.hasPrefix("__IOSBRIDGE__") {
            let rest = String(prompt.dropFirst("__IOSBRIDGE__".count))
            let parts = rest.split(separator: "\u{1F}", maxSplits: 1, omittingEmptySubsequences: false)
            let cmd = parts.count > 0 ? String(parts[0]) : ""
            let payload = parts.count > 1 ? String(parts[1]) : "[]"
            completionHandler(bridge.handle(cmd, payload))
            return
        }
        completionHandler(defaultText)
    }

    // MARK: - 导航

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.allow); return }
        // file:// 允许，外部 http(s) 用系统浏览器打开
        if url.isFileURL { decisionHandler(.allow); return }
        if let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" {
            if navigationAction.navigationType == .linkActivated {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
                return
            }
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // 恢复上次主题背景，避免白屏闪烁
        if let bg = UserDefaults.standard.string(forKey: "bgColor"), !bg.isEmpty {
            webView.evaluateJavaScript("document.documentElement.style.background='\(bg)'", completionHandler: nil)
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {}

    // 关闭安全区自动滚动，保留安全区内边距
    deinit { server?.stop() }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        let bottom = view.safeAreaInsets.bottom
        webView.evaluateJavaScript("document.documentElement.style.setProperty('--safe-b', '\(bottom)px')", completionHandler: nil)
    }
}
