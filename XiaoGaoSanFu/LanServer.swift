import Foundation
import Network
import UIKit
import Darwin

/// 局域网共享服务（Android LanBridge 的 iOS 等价实现）
///
/// 对端契约（与 Android 版一致）：
///   GET  /ping     → {"app":"sanfu-lan","port":38080,"name":..,"devId":..,"group":..,"entries":N}
///   GET  /pull     → {"ok":true,"entries":[{devId,name,at,payload},...]}
///   POST /publish  ← {"devId":..,"name":..,"group":..,"payload":{..}} → {"ok":true}
///
/// 端口范围 38080–38119（与 Android 一致）。
final class LanServer {

    static let shared = LanServer()

    private var listener: NWListener?
    private let queue = DispatchQueue(label: "lan.server")
    private let fm = FileManager.default
    private let stateLock = NSLock()

    private(set) var running = false
    private(set) var port: UInt16 = 0
    private(set) var peers: [[String: Any]] = []
    private(set) var entries: [[String: Any]] = []

    private var docs: URL { fm.urls(for: .documentDirectory, in: .userDomainMask)[0] }
    private var storeURL: URL { docs.appendingPathComponent("share.json") }
    private let kPeers = "lan_peers"

    private init() {
        loadStore()
        loadPeers()
    }

    // MARK: - 元信息

    var devName: String {
        get { UserDefaults.standard.string(forKey: "lan_devname") ?? UIDevice.current.name }
        set { UserDefaults.standard.set(newValue, forKey: "lan_devname") }
    }

    var group: String {
        get { UserDefaults.standard.string(forKey: "lan_group") ?? "default" }
        set { UserDefaults.standard.set(newValue, forKey: "lan_group") }
    }

    /// 本机 Wi-Fi / 热点的 IPv4
    func localIP() -> String {
        var addr = ""
        var ifaddr: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&ifaddr) == 0, let first = ifaddr else { return "" }
        defer { freeifaddrs(ifaddr) }
        var p = first
        while true {
            let f = p.pointee
            if f.ifa_addr.pointee.sa_family == UInt8(AF_INET) {
                let name = String(cString: f.ifa_name)
                if name == "en0" || name == "en1" {
                    var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                    if getnameinfo(f.ifa_addr, socklen_t(f.ifa_addr.pointee.sa_len),
                                   &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 {
                        addr = String(cString: host)
                        if name == "en0" { break }
                    }
                }
            }
            guard let next = f.ifa_next else { break }
            p = next
        }
        return addr
    }

    func info() -> [String: Any] {
        stateLock.lock()
        let r = running, pt = port
        stateLock.unlock()
        return [
            "running": r,
            "ip": r ? localIP() : "",
            "port": Int(pt),
            "name": devName,
            "group": group,
            "devId": devId
        ]
    }

    /// 设备指纹（identifierForVendor 前 12 位，存 Keychain，重装不变）
    private var cachedDevId: String?
    var devId: String {
        if let c = cachedDevId { return c }
        if let v = Keychain.get("ios_devid"), v.count >= 8 {
            cachedDevId = v; return v
        }
        var id: String
        if let v = UIDevice.current.identifierForVendor?.uuidString {
            id = String(v.replacingOccurrences(of: "-", with: "").prefix(12)).uppercased()
        } else {
            id = String(UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(12)).uppercased()
        }
        Keychain.set("ios_devid", id)
        cachedDevId = id
        return id
    }

    // MARK: - 存储

    private func loadStore() {
        guard let d = try? Data(contentsOf: storeURL),
              let a = try? JSONSerialization.jsonObject(with: d) as? [[String: Any]] else {
            entries = []; return
        }
        entries = a
    }

    private func saveStore() {
        if let d = try? JSONSerialization.data(withJSONObject: entries) {
            try? d.write(to: storeURL, options: .atomic)
        }
    }

    private func loadPeers() {
        if let a = UserDefaults.standard.array(forKey: kPeers) as? [[String: Any]] {
            peers = a
        }
    }

    private func savePeers() {
        UserDefaults.standard.set(peers, forKey: kPeers)
    }

    // MARK: - 启停

    @discardableResult
    func start() -> [String: Any] {
        stateLock.lock()
        let already = running
        let oldPort = port
        stateLock.unlock()
        if already { return ["ok": true, "ip": localIP(), "port": Int(oldPort)] }
        let params = NWParameters.tcp
        params.allowLocalEndpointReuse = true

        for p in UInt16(38080)...UInt16(38119) {
            let sem = DispatchSemaphore(value: 0)
            var ok = false
            do {
                let l = try NWListener(using: params, on: NWEndpoint.Port(rawValue: p)!)
                l.newConnectionHandler = { [weak self] conn in self?.handle(conn) }
                l.stateUpdateHandler = { [weak self] st in
                    guard let self = self else { return }
                    switch st {
                    case .ready:
                        self.stateLock.lock()
                        self.running = true
                        self.port = p
                        self.stateLock.unlock()
                        ok = true
                        sem.signal()
                    case .failed:
                        self.stateLock.lock()
                        self.running = false
                        self.stateLock.unlock()
                        sem.signal()
                    default: break
                    }
                }
                l.start(queue: queue)
                listener = l
                _ = sem.wait(timeout: .now() + 0.35)
                if ok { return ["ok": true, "ip": localIP(), "port": Int(p)] }
                l.cancel()
            } catch {
                continue
            }
        }
        return ["ok": false, "error": "端口 38080-38119 都被占用"]
    }

    func stop() {
        listener?.cancel()
        listener = nil
        stateLock.lock()
        running = false
        port = 0
        stateLock.unlock()
    }

    // MARK: - 连接处理

    private func handle(_ conn: NWConnection) {
        conn.start(queue: queue)
        readRequest(conn, buffer: Data())
    }

    private func readRequest(_ conn: NWConnection, buffer: Data) {
        conn.receive(minimumIncompleteLength: 1, maximumLength: 128 * 1024) { [weak self] data, _, complete, err in
            guard let self = self else { return }
            var buf = buffer
            if let d = data { buf.append(d) }
            if err != nil || (complete && buf.isEmpty) { conn.cancel(); return }

            // 找 header 结束 + Content-Length
            guard let sep = buf.range(of: Data("\r\n\r\n".utf8)) else {
                if buf.count > 256 * 1024 { conn.cancel() } else { self.readRequest(conn, buffer: buf) }
                return
            }
            let head = String(data: buf[..<sep.lowerBound], encoding: .utf8) ?? ""
            var need = 0
            for line in head.components(separatedBy: "\r\n") {
                if line.lowercased().hasPrefix("content-length:") {
                    need = Int(line.split(separator: ":")[1].trimmingCharacters(in: .whitespaces)) ?? 0
                }
            }
            let bodyLen = buf.count - sep.upperBound
            if bodyLen < need {
                self.readRequest(conn, buffer: buf)   // 继续等 body
                return
            }
            let body = buf[sep.upperBound..<sep.upperBound + need]
            self.respond(conn, head: head, body: Data(body))
        }
    }

    private func respond(_ conn: NWConnection, head: String, body: Data) {
        let lines = head.components(separatedBy: "\r\n")
        let reqLine = lines.first ?? ""
        let parts = reqLine.split(separator: " ")
        let method = parts.count > 0 ? String(parts[0]).uppercased() : "GET"
        var path = parts.count > 1 ? String(parts[1]) : "/"
        if let q = path.firstIndex(of: "?") { path = String(path[..<q]) }

        switch (method, path) {
        case ("GET", "/ping"):
            stateLock.lock()
            let pt = port
            stateLock.unlock()
            let o: [String: Any] = [
                "app": "sanfu-lan",
                "port": Int(pt),
                "name": devName,
                "devId": devId,
                "group": group,
                "entries": entries.count
            ]
            send(conn, 200, o)

        case ("GET", "/pull"):
            send(conn, 200, ["ok": true, "entries": entries])

        case ("POST", "/publish"):
            guard let obj = try? JSONSerialization.jsonObject(with: body) as? [String: Any] else {
                send(conn, 200, ["ok": false, "error": "bad entry"]); return
            }
            let g = obj["group"] as? String ?? ""
            if !g.isEmpty && g != group {
                send(conn, 200, ["ok": false, "error": "group mismatch"]); return
            }
            let devId = obj["devId"] as? String ?? ""
            guard !devId.isEmpty else {
                send(conn, 200, ["ok": false, "error": "no devId"]); return
            }
            upsertEntry(obj)
            send(conn, 200, ["ok": true])

        case ("GET", "/"):
            let html = "<html><body style='background:#0b1220;color:#cfe3ff;font-family:-apple-system;padding:24px'>"
                + "<h2>小高学三副 · 局域网共享</h2>"
                + "<p><code>GET /ping</code> 设备信息</p>"
                + "<p><code>GET /pull</code> 拉取记录</p>"
                + "<p><code>POST /publish</code> 推送记录</p></body></html>"
            sendRaw(conn, 200, "text/html; charset=utf-8", Data(html.utf8))

        default:
            send(conn, 404, ["ok": false, "error": "not found"])
        }
    }

    private func upsertEntry(_ e: [String: Any]) {
        let devId = e["devId"] as? String ?? ""
        if let i = entries.firstIndex(where: { ($0["devId"] as? String ?? "") == devId }) {
            entries[i] = e
        } else {
            entries.append(e)
        }
        saveStore()
    }

    private func send(_ conn: NWConnection, _ status: Int, _ obj: Any) {
        let data = (try? JSONSerialization.data(withJSONObject: obj)) ?? Data("{}".utf8)
        sendRaw(conn, status, "application/json; charset=utf-8", data)
    }

    private func sendRaw(_ conn: NWConnection, _ status: Int, _ mime: String, _ body: Data) {
        let reason = status == 200 ? "OK" : (status == 404 ? "Not Found" : "Error")
        var head = "HTTP/1.1 \(status) \(reason)\r\n"
        head += "Content-Type: \(mime)\r\n"
        head += "Content-Length: \(body.count)\r\n"
        head += "Access-Control-Allow-Origin: *\r\n"
        head += "Access-Control-Allow-Headers: Content-Type\r\n"
        head += "Connection: close\r\n\r\n"
        var out = Data(head.utf8)
        out.append(body)
        conn.send(content: out, completion: .contentProcessed { _ in conn.cancel() })
    }

    // MARK: - 对外动作（JS 同步调用）

    func addPeer(_ ip: String, _ port: Int, _ name: String) {
        if let i = peers.firstIndex(where: { ($0["ip"] as? String ?? "") == ip }) {
            peers[i] = ["ip": ip, "port": port, "name": name]
        } else {
            peers.append(["ip": ip, "port": port, "name": name])
        }
        savePeers()
    }

    func dropPeers() {
        peers = []
        savePeers()
    }

    /// 把自己的记录推给所有已发现的 peer
    func publish(_ payloadJSON: String) -> [String: Any] {
        guard let payloadObj = try? JSONSerialization.jsonObject(with: Data(payloadJSON.utf8)) else {
            return ["ok": false, "error": "payload 不是合法 JSON"]
        }
        let entry: [String: Any] = [
            "devId": devId,
            "name": devName,
            "group": group,
            "at": Int(Date().timeIntervalSince1970 * 1000),
            "payload": payloadObj
        ]
        upsertEntry(entry)          // 本机也存一份，/pull 能取到

        guard !peers.isEmpty else { return ["ok": true, "sent": 0, "failed": 0] }
        let body = (try? JSONSerialization.data(withJSONObject: entry)) ?? Data()
        var sent = 0, failed = 0
        let lock = NSLock()
        var left = peers.count
        for p in peers {
            let ip = p["ip"] as? String ?? ""
            let pt = p["port"] as? Int ?? 38080
            postJSON("http://\(ip):\(pt)/publish", body) { ok in
                lock.lock()
                if ok { sent += 1 } else { failed += 1 }
                left -= 1
                lock.unlock()
            }
        }
        waitFor(left: { left == 0 }, timeout: 3.0)
        return ["ok": true, "sent": sent, "failed": failed]
    }

    /// 从所有 peer 拉记录并合并进本地存储
    func collect() -> [String: Any] {
        guard !peers.isEmpty else { return ["ok": true, "got": 0, "failed": 0] }
        var got = 0, failed = 0
        let lock = NSLock()
        var left = peers.count
        for p in peers {
            let ip = p["ip"] as? String ?? ""
            let pt = p["port"] as? Int ?? 38080
            getJSON("http://\(ip):\(pt)/pull") { arr in
                lock.lock()
                if let list = arr {
                    for e in list {
                        let d = e["devId"] as? String ?? ""
                        if !d.isEmpty && d != self.devId {
                            self.upsertEntry(e)
                            got += 1
                        }
                    }
                } else {
                    failed += 1
                }
                left -= 1
                lock.unlock()
            }
        }
        waitFor(left: { left == 0 }, timeout: 4.0)
        return ["ok": true, "got": got, "failed": failed]
    }

    /// 在主线程上泵 RunLoop 等待异步任务完成，不阻塞 UI
    private func waitFor(left: @escaping () -> Bool, timeout: TimeInterval) {
        let deadline = Date().addingTimeInterval(timeout)
        while !left() && Date() < deadline {
            RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.05))
        }
    }

    // MARK: - 简易 HTTP 客户端

    private func postJSON(_ url: String, _ body: Data, _ done: @escaping (Bool) -> Void) {
        guard let u = URL(string: url) else { done(false); return }
        var req = URLRequest(url: u)
        req.httpMethod = "POST"
        req.timeoutInterval = 2.5
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = body
        URLSession.shared.dataTask(with: req) { _, resp, err in
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            done(err == nil && code == 200)
        }.resume()
    }

    private func getJSON(_ url: String, _ done: @escaping ([[String: Any]]?) -> Void) {
        guard let u = URL(string: url) else { done(nil); return }
        var req = URLRequest(url: u)
        req.timeoutInterval = 2.5
        URLSession.shared.dataTask(with: req) { data, resp, err in
            guard err == nil, let d = data,
                  let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                  let arr = obj["entries"] as? [[String: Any]] else {
                done(nil); return
            }
            done(arr)
        }.resume()
    }
}
