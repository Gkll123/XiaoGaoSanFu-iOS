import Foundation
import Network

/// 极简本地 HTTP 服务：把 Bundle 里的 www/ 目录映射到 http://127.0.0.1:<port>/
///
/// 为什么要它：WKWebView 直接 loadFileURL 时 localStorage / fetch / XHR 受
/// file:// 源限制（iOS 上 localStorage 经常直接抛错），而 Android WebView 上
/// 这些是开着的。用一个环回 HTTP 源就能让 app.js 一行不改地跑起来。
final class LocalServer {

    private var listener: NWListener?
    private let root: URL
    private let queue = DispatchQueue(label: "local.server")
    private(set) var port: UInt16 = 0

    init(root: URL) { self.root = root }

    func start(completion: @escaping (UInt16) -> Void) {
        do {
            let params = NWParameters.tcp
            params.allowLocalEndpointReuse = true
            // 不限制 interface：只绑环回在某些 iOS 版本上会监听失败，
            // 绑 0.0.0.0 + 只让 WebView 访 127.0.0.1 更稳。
            let l = try NWListener(using: params)
            l.newConnectionHandler = { [weak self] conn in
                self?.handle(conn)
            }
            l.stateUpdateHandler = { [weak self] state in
                guard let self = self else { return }
                switch state {
                case .ready:
                    self.port = l.port?.rawValue ?? 0
                    completion(self.port)
                case .failed:
                    completion(0)
                default:
                    break
                }
            }
            l.start(queue: queue)
            listener = l
        } catch {
            completion(0)
        }
    }

    func stop() { listener?.cancel(); listener = nil }

    // MARK: - 连接处理

    private func handle(_ conn: NWConnection) {
        conn.start(queue: queue)
        readRequest(conn, buffer: Data())
    }

    private func readRequest(_ conn: NWConnection, buffer: Data) {
        conn.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) { [weak self] data, _, isComplete, error in
            guard let self = self else { return }
            var buf = buffer
            if let d = data { buf.append(d) }
            if error != nil || (isComplete && buf.isEmpty) {
                conn.cancel(); return
            }
            if let headEnd = buf.range(of: Data("\r\n\r\n".utf8)) {
                let head = String(data: buf[..<headEnd.lowerBound], encoding: .utf8) ?? ""
                self.respond(conn, head: head)
            } else if buf.count > 64 * 1024 {
                conn.cancel()
            } else {
                self.readRequest(conn, buffer: buf)
            }
        }
    }

    private func respond(_ conn: NWConnection, head: String) {
        let lines = head.components(separatedBy: "\r\n")
        let reqLine = lines.first ?? ""
        let parts = reqLine.split(separator: " ")
        var path = parts.count > 1 ? String(parts[1]) : "/"

        if let q = path.firstIndex(of: "?") { path = String(path[..<q]) }
        if let h = path.firstIndex(of: "#") { path = String(path[..<h]) }
        path = path.removingPercentEncoding ?? path
        if path.hasPrefix("/") { path.removeFirst() }
        if path.isEmpty { path = "index.html" }

        // 防目录穿越
        if path.contains("..") { send(conn, status: 403, body: Data("forbidden".utf8), mime: "text/plain"); return }

        let fileURL = root.appendingPathComponent(path)
        guard FileManager.default.fileExists(atPath: fileURL.path),
              let data = try? Data(contentsOf: fileURL) else {
            send(conn, status: 404, body: Data("not found".utf8), mime: "text/plain")
            return
        }
        send(conn, status: 200, body: data, mime: mimeOf(fileURL.pathExtension))
    }

    private func send(_ conn: NWConnection, status: Int, body: Data, mime: String) {
        let reason = status == 200 ? "OK" : (status == 403 ? "Forbidden" : "Not Found")
        var head = "HTTP/1.1 \(status) \(reason)\r\n"
        head += "Content-Type: \(mime)\r\n"
        head += "Content-Length: \(body.count)\r\n"
        head += "Cache-Control: no-cache\r\n"
        head += "Accept-Ranges: bytes\r\n"
        head += "Connection: close\r\n\r\n"
        var out = Data(head.utf8)
        out.append(body)
        conn.send(content: out, completion: .contentProcessed { _ in conn.cancel() })
    }

    private func mimeOf(_ ext: String) -> String {
        switch ext.lowercased() {
        case "html", "htm": return "text/html; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "gif": return "image/gif"
        case "webp": return "image/webp"
        case "svg": return "image/svg+xml"
        case "ttf": return "font/ttf"
        case "woff": return "font/woff"
        case "woff2": return "font/woff2"
        case "pdf": return "application/pdf"
        case "txt": return "text/plain; charset=utf-8"
        default: return "application/octet-stream"
        }
    }
}
