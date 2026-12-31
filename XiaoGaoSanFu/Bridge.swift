import Foundation
import Security
import UIKit
import WebKit
import AVFoundation

/// 全部 Android 原生桥的 iOS 等价实现。
/// JS 侧是同步调用（Android 上是 @JavascriptInterface 同步返回），
/// WKWebView 的 messageHandler 是异步的，所以这里用「prompt 拦截」做同步通道：
///   JS  window.prompt('__IOSBRIDGE__' + cmd, JSON.stringify(args))
///   Swift 走 WKUIDelegate.runJavaScriptTextInputPanelWithPrompt 同步拿到返回值
final class JSBridge: NSObject, AVSpeechSynthesizerDelegate {

    weak var webView: WKWebView?
    weak var window: UIWindow?

    /// 状态栏浅色底（= 深色文字），由 WebViewController 消费
    var statusBarLightBg = true
    var statusBarDidChange: ((Bool) -> Void)?

    private let synth = AVSpeechSynthesizer()
    private var httpResult = ""
    private var httpTask: URLSessionDataTask?

    private let fm = FileManager.default
    private var docs: URL { fm.urls(for: .documentDirectory, in: .userDomainMask)[0] }
    private var downloads: URL {
        let u = docs.appendingPathComponent("Downloads", isDirectory: true)
        if !fm.fileExists(atPath: u.path) { try? fm.createDirectory(at: u, withIntermediateDirectories: true) }
        return u
    }

    override init() {
        super.init()
        synth.delegate = self
    }

    // MARK: - 入口

    /// 返回 nil 表示不是桥调用（交还给 WebView 默认行为）
    func handle(_ cmd: String, _ payload: String) -> String {
        var args: [Any] = []
        if let d = payload.data(using: .utf8),
           let obj = try? JSONSerialization.jsonObject(with: d),
           let arr = obj as? [Any] {
            args = arr
        }
        let parts = cmd.split(separator: ".")
        let cls = parts.count > 1 ? String(parts[0]) : ""
        let fn  = parts.count > 1 ? String(parts[1]) : cmd

        switch cls {
        case "AndroidFile":  return fileBridge(fn, args)
        case "AndroidTTS":   return ttsBridge(fn, args)
        case "AndroidPdf":   return pdfBridge(fn, args)
        case "AndroidLan":   return lanBridge(fn, args)
        case "AndroidHttp":  return httpBridge(fn, args)
        default:             return ""
        }
    }

    private func s(_ a: [Any], _ i: Int) -> String {
        guard i < a.count else { return "" }
        if let v = a[i] as? String { return v }
        if let v = a[i] as? NSNumber { return v.stringValue }
        return "\(a[i])"
    }
    private func b(_ v: Bool) -> String { v ? "1" : "" }

    // MARK: - AndroidFile

    private func resolve(_ path: String) -> URL? {
        if path.hasPrefix("/") {
            if fm.fileExists(atPath: path) { return URL(fileURLWithPath: path) }
            let name = (path as NSString).lastPathComponent
            for base in [downloads, docs] {
                let u = base.appendingPathComponent(name)
                if fm.fileExists(atPath: u.path) { return u }
            }
            return nil
        }
        for base in [downloads, docs] {
            let u = base.appendingPathComponent(path)
            if fm.fileExists(atPath: u.path) { return u }
        }
        return nil
    }

    private func fileBridge(_ fn: String, _ a: [Any]) -> String {
        switch fn {
        case "saveText", "saveTextOverwrite":
            let name = s(a, 0), text = s(a, 1)
            guard !name.isEmpty else { return "" }
            let u = downloads.appendingPathComponent((name as NSString).lastPathComponent)
            do { try text.write(to: u, atomically: true, encoding: .utf8); return "1" }
            catch { return "" }

        case "readText":
            let p = s(a, 0)
            guard let u = resolve(p) else { return "" }
            return (try? String(contentsOf: u, encoding: .utf8)) ?? ""

        case "saveBytes":
            let name = s(a, 0), b64 = s(a, 1)
            guard let data = Data(base64Encoded: b64, options: .ignoreUnknownCharacters) else { return "" }
            let u = downloads.appendingPathComponent((name as NSString).lastPathComponent)
            do { try data.write(to: u); return "1" } catch { return "" }

        case "saveBgColor":
            UserDefaults.standard.set(s(a, 0), forKey: "bgColor")
            return ""

        case "listBackups":
            var out: [[String: Any]] = []
            let keys: [URLResourceKey] = [.contentModificationDateKey, .fileSizeKey]
            for base in [downloads, docs] {
                guard let items = try? fm.contentsOfDirectory(at: base,
                        includingPropertiesForKeys: keys, options: .skipsHiddenFiles) else { continue }
                for u in items where u.pathExtension.lowercased() == "json" {
                    let v = try? u.resourceValues(forKeys: Set(keys))
                    let t = (v?.contentModificationDate ?? Date()).timeIntervalSince1970 * 1000
                    out.append([
                        "name": u.lastPathComponent,
                        "path": u.path,
                        "time": Int(t),
                        "size": v?.fileSize ?? 0
                    ])
                }
            }
            if let d = try? JSONSerialization.data(withJSONObject: out), let j = String(data: d, encoding: .utf8) {
                return j
            }
            return "[]"

        default: return ""
        }
    }

    // MARK: - AndroidTTS

    private func ttsBridge(_ fn: String, _ a: [Any]) -> String {
        switch fn {
        case "available":
            return "1"

        case "speak":
            let text = s(a, 0)
            let rate = Float(s(a, 1)) ?? 1.0
            if text.isEmpty { return "" }
            if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
            let u = AVSpeechUtterance(string: text)
            u.voice = AVSpeechSynthesisVoice(language: "zh-CN")
            u.rate = min(AVSpeechUtteranceMaximumSpeechRate,
                         max(AVSpeechUtteranceMinimumSpeechRate, AVSpeechUtteranceDefaultSpeechRate * rate))
            synth.speak(u)
            return ""

        case "stop":
            if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
            return ""

        case "setStatusBar":
            // 第二个参数 sbLight = 浅色底（需要深色文字）
            let lightBg = (s(a, 1) == "true" || s(a, 1) == "1")
            statusBarLightBg = lightBg
            statusBarDidChange?(lightBg)
            return ""

        default: return ""
        }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        webView?.evaluateJavaScript("window.__ttsEnded && window.__ttsEnded()", completionHandler: nil)
    }
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        webView?.evaluateJavaScript("window.__ttsEnded && window.__ttsEnded()", completionHandler: nil)
    }

    // MARK: - AndroidPdf

    private func pdfBridge(_ fn: String, _ a: [Any]) -> String {
        switch fn {
        case "available":
            return "1"

        case "root":
            return docs.path

        case "readBase64":
            let rel = s(a, 0)
            guard let u = resolve(rel), let d = try? Data(contentsOf: u) else { return "" }
            return d.base64EncodedString()

        case "sizeOf":
            let rel = s(a, 0)
            guard let u = resolve(rel),
                  let v = try? u.resourceValues(forKeys: [.fileSizeKey]) else { return "0" }
            return String(v.fileSize ?? 0)

        case "back":
            if let w = webView, w.canGoBack { w.goBack() }
            return ""

        case "copyText":
            let t = s(a, 0)
            UIPasteboard.general.string = t
            return "OK"

        default: return ""
        }
    }

    // MARK: - AndroidLan

    private let kReg = "ios_registry"

    private func deviceId() -> String { LanServer.shared.devId }

    private func lanBridge(_ fn: String, _ a: [Any]) -> String {
        switch fn {
        case "devId":
            return deviceId()

        case "regRead":
            return Keychain.get(kReg) ?? ""

        case "regWrite":
            Keychain.set(kReg, s(a, 0))
            return "1"

        case "info":
            return json(LanServer.shared.info())

        case "start":
            return json(LanServer.shared.start())

        case "stop":
            LanServer.shared.stop()
            return json(["ok": true])

        case "setGroup":
            LanServer.shared.group = s(a, 0); return ""

        case "setDevName":
            LanServer.shared.devName = s(a, 0); return ""

        case "peers":
            return json(LanServer.shared.peers)

        case "entries":
            return json(LanServer.shared.entries)

        case "publish":
            return json(LanServer.shared.publish(s(a, 0)))

        case "collect":
            return json(LanServer.shared.collect())

        case "addPeer":
            LanServer.shared.addPeer(s(a, 0), Int(s(a, 1)) ?? 38080, s(a, 2)); return ""

        case "dropPeers":
            LanServer.shared.dropPeers(); return ""

        default: return ""
        }
    }

    private func json(_ o: Any) -> String {
        guard let d = try? JSONSerialization.data(withJSONObject: o),
              let s = String(data: d, encoding: .utf8) else { return "{}" }
        return s
    }

    // MARK: - AndroidHttp（异步：postStart 起请求，poll 取结果）

    private func httpBridge(_ fn: String, _ a: [Any]) -> String {
        switch fn {
        case "postStart":
            let url = s(a, 0), auth = s(a, 1), body = s(a, 2)
            httpResult = ""
            httpTask?.cancel()
            guard let u = URL(string: url) else { httpResult = json(["__err": "bad url"]); return "" }
            var req = URLRequest(url: u)
            req.httpMethod = "POST"
            req.timeoutInterval = 120
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            if !auth.isEmpty {
                if auth.lowercased().hasPrefix("bearer ") || auth.count > 40 {
                    req.setValue(auth, forHTTPHeaderField: "Authorization")
                } else {
                    req.setValue(auth, forHTTPHeaderField: "x-api-key")
                    req.setValue("2023-06-01", forHTTPHeaderField: "anthropic-version")
                }
            }
            req.httpBody = body.data(using: .utf8)
            let t = URLSession.shared.dataTask(with: req) { [weak self] data, resp, err in
                guard let self = self else { return }
                if let e = err {
                    self.httpResult = self.json(["__err": e.localizedDescription])
                    return
                }
                let code = (resp as? HTTPURLResponse)?.statusCode ?? 200
                let text = data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
                self.httpResult = self.json(["__status": code, "__body": text])
            }
            httpTask = t
            t.resume()
            return ""

        case "poll":
            let r = httpResult
            if !r.isEmpty { httpResult = "" }
            return r

        default: return ""
        }
    }
}

// MARK: - 极简 Keychain 封装（设备指纹 / 注册表，重装不丢）

enum Keychain {
    private static let service = "com.xiaogao.sanfu"

    static func set(_ key: String, _ value: String) {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key
        ]
        SecItemDelete(q as CFDictionary)
        var add = q
        add[kSecValueData as String] = Data(value.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(add as CFDictionary, nil)
    }

    static func get(_ key: String) -> String? {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess,
              let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }
}
