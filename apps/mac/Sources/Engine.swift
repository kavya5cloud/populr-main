import Foundation
import WebKit

// Runs the shared checker (engine.ts) and fetches the pages it asks for.

struct Outcome: Decodable { var view: Report?; var raw: String?; var error: String? }

struct Report: Codable, Equatable {
    struct Item: Codable, Equatable { var path: String?; var found: String }
    struct Group: Codable, Equatable, Identifiable {
        var id: String; var rule: String; var severity: Severity; var label: String; var why: String; var fix: String
        var items: [Item]; var prompt: String; var readers: [Reader]?
        /// Where it is, in a few words.
        var place: String { items.count == 1 ? (items[0].path ?? "Whole site") : "\(items.count) pages" }
    }
    struct Note: Codable, Equatable { var severity: Severity; var label: String; var found: String; var fix: String }
    struct Page: Codable, Equatable, Identifiable {
        var id: String { path }
        var path: String; var url: String; var status: Int; var title: String?; var hidden: String?; var name: String
        var googleTitle: String; var googleText: String; var borrowed: Bool
        var shareTitle: String; var shareText: String; var image: String?; var reads: String; var problems: [Note]
        var toFix: Int { problems.filter { $0.severity != .tip }.count }
        var worst: Severity? { Severity.allCases.first { s in problems.contains { $0.severity == s } } }
        var shown: String { title ?? "" }
    }
    struct Kind: Codable, Equatable { var label: String; var paths: [String]; var severity: Severity }
    struct Text: Codable, Equatable { var path: String; var what: String; var before: String?; var after: String? }
    struct Changes: Codable, Equatable { var fixed: [Kind]; var added: [Kind]; var fixedCount: Int; var addedCount: Int; var texts: [Text] }

    var origin: String; var host: String; var local: Bool; var unread: Int; var passed: Int; var run: Int
    var errors: Int; var warnings: Int; var tips: Int
    var groups: [Group]; var prompt: String; var text: String; var pages: [Page]; var changes: Changes?
    var toFix: Int { errors + warnings }
    var home: Page? { pages.first { $0.path == "/" } ?? pages.first }
    func toFix(for r: Reader) -> Int { groups.filter { $0.severity != .tip && ($0.readers ?? []).contains(r) }.reduce(0) { $0 + $1.items.count } }
}

enum Reader: String, Codable, CaseIterable {
    case google, share, ai
    var name: String { switch self { case .google: "Google"; case .share: "Shared links"; case .ai: "AI assistants" } }
    var short: String { switch self { case .google: "Google"; case .share: "Links"; case .ai: "AI" } }
}

enum Severity: String, Codable, CaseIterable { case error, warning, tip }

@MainActor
final class Engine: NSObject, WKScriptMessageHandlerWithReply {
    private var view: WKWebView?
    private var progress: ((Int, Int) -> Void)?
    /// Told each address as it's asked for.
    var reading: ((URL) -> Void)?
    private let fetcher = Fetcher()

    private func ready() async throws -> WKWebView {
        if let view { return view }
        guard let file = Bundle.main.url(forResource: "engine", withExtension: "js") else { throw CocoaError(.fileNoSuchFile) }
        let setup = WKWebViewConfiguration()
        setup.websiteDataStore = .nonPersistent()
        setup.userContentController.addUserScript(WKUserScript(source: try String(contentsOf: file, encoding: .utf8), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        setup.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "get")
        setup.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "progress")
        let made = WKWebView(frame: .zero, configuration: setup)
        made.loadHTMLString("<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'\">", baseURL: nil)
        while made.isLoading { try await Task.sleep(for: .milliseconds(20)) }
        view = made
        return made
    }

    func address(_ raw: String) async -> String? {
        guard let page = try? await ready() else { return nil }
        return try? await page.callAsyncJavaScript("return populr.address(raw)", arguments: ["raw": raw], contentWorld: .page) as? String
    }

    func check(_ start: String, maxPages: Int, last: String?, progress: @escaping (Int, Int) -> Void) async -> Outcome {
        self.progress = progress
        defer { self.progress = nil }
        do {
            let page = try await ready()
            let said = try await page.callAsyncJavaScript("return await populr.check(start, max, last)", arguments: ["start": start, "max": maxPages, "last": last ?? NSNull()], contentWorld: .page)
            guard let text = said as? String else { throw CocoaError(.coderInvalidValue) }
            return try JSONDecoder().decode(Outcome.self, from: Data(text.utf8))
        } catch {
            view = nil // If it broke, the next check starts with a fresh one.
            return Outcome(error: "The site couldn't be read. Try again in a moment.")
        }
    }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        if message.name == "progress", let n = message.body as? [Int], n.count == 2 { progress?(n[0], n[1]); return (nil, nil) }
        guard message.name == "get", let text = message.body as? String, let url = URL(string: text), ["http", "https"].contains(url.scheme) else { return (nil, nil) }
        reading?(url)
        return (await fetcher.get(url), nil)
    }
}

/// One page at a time, as a visitor with no cookies would get it, and never more than 4 MB of it.
final class Fetcher: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    private final class Job { var data = Data(); var done: CheckedContinuation<[String: Any]?, Never>?; var skipped = false }
    private var jobs: [Int: Job] = [:]
    private let lock = NSLock()
    private lazy var session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.httpShouldSetCookies = false; c.httpCookieAcceptPolicy = .never; c.urlCache = nil
        c.timeoutIntervalForRequest = 25; c.timeoutIntervalForResource = 45; c.httpMaximumConnectionsPerHost = 6
        c.httpAdditionalHeaders = ["User-Agent": "PopulrSEO-Mac/1.0 (+https://www.trypopulr.in/developers)", "Accept": "text/html,application/xhtml+xml,*/*;q=0.8"]
        return URLSession(configuration: c, delegate: self, delegateQueue: nil)
    }()

    func get(_ url: URL) async -> [String: Any]? {
        await withCheckedContinuation { k in
            let task = session.dataTask(with: url)
            let job = Job(); job.done = k
            lock.withLock { jobs[task.taskIdentifier] = job }
            task.resume()
        }
    }

    func urlSession(_ s: URLSession, dataTask t: URLSessionDataTask, didReceive r: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        let type = r.mimeType ?? ""
        let media = ["image/", "video/", "audio/", "font/"].contains { type.lowercased().hasPrefix($0) }
        if media || r.expectedContentLength > 8_000_000 { lock.withLock { jobs[t.taskIdentifier]?.skipped = true }; completionHandler(.cancel) } else { completionHandler(.allow) }
    }
    func urlSession(_ s: URLSession, dataTask t: URLSessionDataTask, didReceive data: Data) {
        let full = lock.withLock { () -> Bool in
            guard let job = jobs[t.taskIdentifier] else { return false }
            job.data.append(data)
            if job.data.count > 4_000_000 { job.skipped = true; return true }
            return false
        }
        if full { t.cancel() }
    }
    func urlSession(_ s: URLSession, task t: URLSessionTask, didCompleteWithError error: Error?) {
        guard let job = lock.withLock({ jobs.removeValue(forKey: t.taskIdentifier) }) else { return }
        guard let r = t.response as? HTTPURLResponse, error == nil || job.skipped else { job.done?.resume(returning: nil); return }
        job.done?.resume(returning: [
            "url": (r.url ?? t.originalRequest?.url)?.absoluteString ?? "", "status": r.statusCode,
            "text": String(decoding: job.data.prefix(4_000_000), as: UTF8.self),
            "type": r.value(forHTTPHeaderField: "Content-Type") ?? "", "robotsTag": r.value(forHTTPHeaderField: "X-Robots-Tag") ?? "",
        ])
    }
}
