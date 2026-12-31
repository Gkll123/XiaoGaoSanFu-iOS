import UIKit
import WebKit

final class WebViewController: UIViewController, WKUIDelegate, WKNavigationDelegate {

    private var webView: WKWebView!
    private let bridge = JSBridge()
    private var server: LocalServer?
    private var loaded = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.855, green: 0.894, blue: 0.871, alpha: 1.0)

        let cfg = WKWebViewConfiguration()
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = true
        cfg.preferences.javaScriptEnabled = true
        cfg.preferences.domStorageEnabled = true
        cfg.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")
        cfg.preferences.setValue(true, forKey: "allowUniversalAccessFromFileURLs")
        cfg.userContentController.addUserScript(
            WKUserScript(source: bridgeScript(), injectionTime: .atDocumentStart, forMainFrameOnly: false)
        )

        webView = WKWebView(frame: view.bounds, configuration: cfg)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.uiDelegate = self
        webView.navigationDelegate = self
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.isOpaque = true
        webView.backgroundColor = UIColor(red: 0.855, green: 0.894, blue: 0.871, alpha: 1.0)

        bridge.webView = webView
        bridge.window = view.window
        bridge.statusBarDidChange = { [weak self] _ in
            self?.setNeedsStatusBarAppearanceUpdate()
        }

        view.addSubview(webView)

        // 定位 www 目录：兼容 folder reference 与 bundle 子目录两种打包方式
        let www: URL? = Bundle.main.url(forResource: "www", withExtension: nil)
            ?? Bundle.main.resourceURL?.appendingPathComponent("www")
        guard let root = www,
              FileManager.default.fileExists(atPath: root.appendingPathComponent("index.html").path) else {
            showError("www 资源缺失\n\(Bundle.main.resourceURL?.path ?? "nil")")
            return
        }
        let indexURL = root.appendingPathComponent("index.html")

        // 直接加载 file://（iOS WKWebView 在 allowingReadAccessTo 下支持 localStorage）
        loadFile(indexURL, root: root)

        // 后台再尝试起环回 HTTP 服务；若成功且还未加载，则用 HTTP 源重载
        let srv = LocalServer(root: root)
        server = srv
        srv.start { [weak self] port in
            guard let self = self, port > 0, !self.loaded else { return }
            if let u = URL(string: "http://127.0.0.1:\(port)/index.html") {
                self.webView.load(URLRequest(url: u))
            }
        }
    }

    private func loadFile(_ url: URL, root: URL) {
        loaded = true
        webView.loadFileURL(url, allowingReadAccessTo: root)
    }

    private func showError(_ msg: String) {
        let tv = UITextView(frame: view.bounds.insetBy(dx: 20, dy: 80))
        tv.text = "小高学三副启动失败\n\(msg)"
        tv.font = .systemFont(ofSize: 15)
        tv.textColor = .label
        tv.backgroundColor = .clear
        tv.isEditable = false
        view.addSubview(tv)
    }

    private func bridgeScript() -> String {
        if let u = Bundle.main.url(forResource: "ios-bridge", withExtension: "js"),
           let s = try? String(contentsOf: u, encoding: .utf8) { return s }
        return ""
    }

    override var preferredStatusBarStyle: UIStatusBarStyle {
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
        if url.isFileURL { decisionHandler(.allow); return }
        if let host = url.host, host == "127.0.0.1" || host == "localhost" {
            decisionHandler(.allow); return
        }
        if let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" {
            if navigationAction.navigationType == .linkActivated {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
                return
            }
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showError("加载失败：\(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showError("加载失败：\(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if let bg = UserDefaults.standard.string(forKey: "bgColor"), !bg.isEmpty {
            webView.evaluateJavaScript("document.documentElement.style.background='\(bg)'", completionHandler: nil)
        }
    }

    deinit { server?.stop() }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        let bottom = view.safeAreaInsets.bottom
        webView.evaluateJavaScript("document.documentElement.style.setProperty('--safe-b', '\(bottom)px')", completionHandler: nil)
    }
}
