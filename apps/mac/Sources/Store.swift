import AppKit
import Combine
import ServiceManagement
import UserNotifications

// The websites someone added, their last check, and the daily one.
// Everything is kept in this Mac's Application Support folder and nowhere else.

struct Website: Codable, Identifiable, Equatable {
    var id = UUID()
    var address: String
    var host: String
    var daily = false
    var checkedAt: Date?
    var triedAt: Date?
    var report: Report?
    var problem: String?
    var history: [Past]?

    /// What each check found, so the app can show whether a site is getting better.
    struct Past: Codable, Equatable { var at: Date; var toFix: Int; var passed: Int; var run: Int; var pages: Int }
    var name: String { host.hasPrefix("www.") ? String(host.dropFirst(4)) : host }
}

/// A site's icon, and whether it's a full tile or a mark that needs a white one behind it.
struct Icon {
    var image: NSImage; var fills = false
    init?(_ data: Data) {
        guard let i = NSImage(data: data), i.isValid, i.size.width > 0,
              let b = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 32, pixelsHigh: 32, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
        image = i
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: b)
        i.draw(in: NSRect(x: 0, y: 0, width: 32, height: 32))
        NSGraphicsContext.restoreGraphicsState()
        fills = [(1, 16), (30, 16), (16, 1), (16, 30)].allSatisfy { (b.colorAt(x: $0.0, y: $0.1)?.alphaComponent ?? 0) > 0.9 }
    }
}

enum Tab: String, CaseIterable { case overview = "Overview", issues = "Issues", pages = "Pages" }

@MainActor
final class Store: ObservableObject {
    @Published private(set) var sites: [Website] = []
    @Published var selected: Website.ID? { didSet { if selected != oldValue { page = nil; issue = nil; reader = nil } } }
    @Published var tab = Tab.overview
    /// What's open inside a site: a page, a problem, and whose problems are listed.
    @Published var page: String?
    @Published var issue: String?
    @Published var reader: Reader?
    /// Goes up each time someone asks to find something, which puts the typing there.
    @Published var asked = 0
    /// The page being read right now.
    @Published private(set) var reading: String?
    @Published private(set) var icons: [Website.ID: Icon] = [:]
    @Published private(set) var progress: [Website.ID: String] = [:]
    @Published private(set) var nearby: [Nearby] = []
    @Published var said: String?

    struct Nearby: Identifiable, Equatable { var id: Int { port }; var port: Int; var title: String }

    private let engine = Engine()
    private let folder: URL
    private var waiting: [Website.ID] = []
    private var timer: Timer?

    init() {
        let base = ProcessInfo.processInfo.environment["POPULR_DATA"].map { URL(fileURLWithPath: $0) }
            ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Populr SEO")
        folder = base
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        if let d = try? Data(contentsOf: base.appendingPathComponent("sites.json")) {
            if let list = try? JSONDecoder().decode([Website].self, from: d) { sites = list }
            // A file this version can't read is kept, not written over.
            else { try? FileManager.default.moveItem(at: base.appendingPathComponent("sites.json"), to: base.appendingPathComponent("sites-\(Int(Date().timeIntervalSince1970)).json")) }
        }
        selected = sites.first?.id
        engine.reading = { [weak self] u in self?.reading = u.path.isEmpty ? "/" : u.path }
        for s in sites { icons[s.id] = (try? Data(contentsOf: iconFile(s.id))).flatMap(Icon.init) }
        for s in sites where icons[s.id] == nil { if let r = s.report { Task { await findIcon(s.id, r.origin) } } }
        timer = Timer.scheduledTimer(withTimeInterval: 600, repeats: true) { [weak self] _ in Task { @MainActor in self?.checkDue() } }
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in try? await Task.sleep(for: .seconds(30)); self?.checkDue() }
        }
        checkDue()
    }

    func show(page path: String) { page = path; tab = .pages }
    func show(issue id: String) { issue = id; reader = nil; tab = .issues }
    func show(reader r: Reader) { reader = r; issue = nil; tab = .issues }
    var current: Website? { sites.first { $0.id == selected } }
    var toFix: Int { sites.reduce(0) { $0 + ($1.report?.toFix ?? 0) } }
    func isChecking(_ id: Website.ID) -> Bool { progress[id] != nil }

    private func save() {
        if let d = try? JSONEncoder().encode(sites) { try? d.write(to: folder.appendingPathComponent("sites.json"), options: .atomic) }
    }
    private func rawFile(_ id: Website.ID) -> URL { folder.appendingPathComponent("last-\(id.uuidString).json") }
    private func iconFile(_ id: Website.ID) -> URL { folder.appendingPathComponent("icon-\(id.uuidString)") }
    private func edit(_ id: Website.ID, _ change: (inout Website) -> Void) {
        guard let i = sites.firstIndex(where: { $0.id == id }) else { return }
        change(&sites[i]); save()
    }

    /// Adds a website and checks it. Returns what's wrong with the address, if anything is.
    func add(_ raw: String) async -> String? {
        guard let address = await engine.address(raw), let url = URL(string: address), let host = url.host else { return "Enter an address, like example.com" }
        let shown = url.port.map { "\(host):\($0)" } ?? host
        let bare = { (h: String) in h.hasPrefix("www.") ? String(h.dropFirst(4)) : h }
        if let there = sites.first(where: { bare($0.host) == bare(shown) }) { selected = there.id; check(there.id); return nil }
        let site = Website(address: address, host: shown)
        sites.append(site); selected = site.id; tab = .overview; save(); check(site.id)
        return nil
    }

    func remove(_ id: Website.ID) {
        guard let i = sites.firstIndex(where: { $0.id == id }) else { return }
        sites.remove(at: i); waiting.removeAll { $0 == id }; progress[id] = nil
        icons[id] = nil
        for f in [rawFile(id), iconFile(id)] { try? FileManager.default.removeItem(at: f) }
        if selected == id { selected = sites.isEmpty ? nil : sites[min(i, sites.count - 1)].id }
        save()
    }

    // One site at a time: it's kinder to them, and to this Mac.
    func check(_ id: Website.ID) {
        guard progress[id] == nil else { return }
        progress[id] = "Waiting"
        waiting.append(id)
        if waiting.count == 1 { Task { await work() } }
    }
    func checkAll() { for s in sites { check(s.id) } }
    func checkDue() {
        let now = Date()
        // A failed try waits an hour, so a site that's down isn't asked every ten minutes.
        for s in sites where s.daily && now.timeIntervalSince(s.checkedAt ?? .distantPast) > 23.5 * 3600 && now.timeIntervalSince(s.triedAt ?? .distantPast) > 3600 { check(s.id) }
    }

    private func work() async {
        while let id = waiting.first {
            if let site = sites.first(where: { $0.id == id }) {
                progress[id] = "Reading the site"
                let last = try? String(contentsOf: rawFile(id), encoding: .utf8)
                let r = await engine.check(site.address, maxPages: 60, last: last) { [weak self] n, of in self?.progress[id] = "\(n) of \(of) pages" }
                if sites.contains(where: { $0.id == id }) {
                    if let report = r.view {
                        try? r.raw?.write(to: rawFile(id), atomically: true, encoding: .utf8)
                        edit(id) { $0.report = report; $0.host = report.host; $0.checkedAt = Date(); $0.triedAt = Date(); $0.problem = nil
                            $0.history = (($0.history ?? []) + [.init(at: Date(), toFix: report.toFix, passed: report.passed, run: report.run, pages: report.pages.count)]).suffix(200) }
                        Task { await findIcon(id, report.origin) }
                        if site.daily { notify(report) }
                        if id == selected { Tide.shared.pulse() }
                    } else { edit(id) { $0.problem = r.error; $0.triedAt = Date() } }
                }
            }
            progress[id] = nil; reading = nil
            waiting.removeAll { $0 == id }
        }
    }

    // ── The site's own icon, from the site itself ──

    private func findIcon(_ id: Website.ID, _ origin: String) async {
        guard let base = URL(string: origin) else { return }
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 10; c.httpShouldSetCookies = false
        let session = URLSession(configuration: c)
        defer { session.finishTasksAndInvalidate() }
        var tries: [URL] = []
        if let (d, r) = try? await session.data(from: base) {
            let html = String(decoding: d.prefix(400_000), as: UTF8.self)
            func value(_ name: String, _ tag: Substring) -> String? {
                guard let m = tag.range(of: "\\b\(name)\\s*=\\s*(\"[^\"]*\"|'[^']*'|[^\\s>]+)", options: [.regularExpression, .caseInsensitive]) else { return nil }
                return tag[m].drop { $0 != "=" }.dropFirst().trimmingCharacters(in: CharacterSet(charactersIn: "\"' \n\t")).replacingOccurrences(of: "&amp;", with: "&")
            }
            var from = html.startIndex, found: [(Bool, URL)] = []
            while found.count < 12, let m = html.range(of: "<link\\b[^>]*>", options: [.regularExpression, .caseInsensitive], range: from..<html.endIndex) {
                from = m.upperBound
                guard let rel = value("rel", html[m])?.lowercased(), rel.contains("icon"), !rel.contains("mask"), let href = value("href", html[m]),
                      let u = URL(string: href, relativeTo: r.url ?? base)?.absoluteURL, ["http", "https"].contains(u.scheme) else { continue }
                found.append((rel.contains("apple"), u))
            }
            // The one made for phones is the sharpest.
            tries = found.filter(\.0).map(\.1) + found.filter { !$0.0 }.map(\.1)
        }
        tries.append(base.appendingPathComponent("favicon.ico"))
        for u in tries.prefix(4) {
            guard let (d, r) = try? await session.data(from: u), (r as? HTTPURLResponse)?.statusCode == 200, d.count < 1_000_000, let i = Icon(d),
                  sites.contains(where: { $0.id == id }) else { continue }
            icons[id] = i
            try? d.write(to: iconFile(id), options: .atomic)
            return
        }
    }

    #if SNAP
    func pretend(_ id: Website.ID, _ text: String?) { progress[id] = text; reading = text == nil ? nil : "/pricing"; if text != nil { edit(id) { $0.report = nil } } }
    #endif

    // ── The daily check ──

    func setDaily(_ id: Website.ID, _ on: Bool) async {
        edit(id) { $0.daily = on }
        guard on else { return }
        let ok = (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false
        if !ok { said = "It's checked every day while Populr SEO is open. To be told when something gets worse, allow notifications in System Settings." }
    }

    private func notify(_ r: Report) {
        guard let c = r.changes, c.addedCount > 0 else { return }
        let n = UNMutableNotificationContent()
        n.title = r.host
        let kinds = c.added.filter { $0.severity != .tip }.map { $0.label.lowercased() }
        n.body = "\(c.addedCount) new \(c.addedCount == 1 ? "problem" : "problems") since the last check: \(kinds.prefix(3).joined(separator: ", "))."
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: r.origin, content: n, trigger: nil))
    }

    var opensAtLogin: Bool {
        get { SMAppService.mainApp.status == .enabled }
        set {
            objectWillChange.send()
            do { if newValue { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() } }
            catch { said = "That didn't work. You can add Populr SEO under System Settings, General, Login Items." }
        }
    }

    // ── Sites running on this Mac ──

    func lookNearby() async {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 4
        let session = URLSession(configuration: c)
        let found = await withTaskGroup(of: Nearby?.self) { group in
            for port in [3000, 3001, 3002, 3011, 4000, 4200, 4321, 5000, 5173, 5174, 8000, 8080, 8888] {
                group.addTask {
                    guard let (d, r) = try? await session.data(from: URL(string: "http://localhost:\(port)/")!), let h = r as? HTTPURLResponse, h.statusCode < 400,
                          (h.mimeType ?? "").contains("html") else { return nil }
                    let html = String(decoding: d.prefix(200_000), as: UTF8.self)
                    let title = html.range(of: "<title[^>]*>[^<]*", options: [.regularExpression, .caseInsensitive]).map { html[$0].drop { $0 != ">" }.dropFirst() } ?? ""
                    return Nearby(port: port, title: title.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "&amp;", with: "&"))
                }
            }
            return await group.reduce(into: [Nearby]()) { if let n = $1 { $0.append(n) } }
        }
        nearby = found.sorted { $0.port < $1.port }
    }

    func copy(_ text: String, _ message: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        said = message
    }
}
