import SwiftUI

// The window: one piece of glass over the light. Where to look on the far left, the websites
// beside it, and the chosen one on a pane that floats on the right.

struct Main: View {
    @EnvironmentObject var store: Store
    @AppStorage("showsWebsites") private var wide = true
    @State private var night = false
    @State private var size = CGSize.zero
    private var mood: [Int] { let r = store.current?.report; return [r?.toFix ?? 0, r?.errors ?? 0] }

    var body: some View {
        ZStack {
            Flow(night: night)
            HStack(spacing: 0) {
                Rail()
                if wide && !store.sites.isEmpty { Sites().frame(width: 218).transition(.move(edge: .leading).combined(with: .opacity)) }
                ZStack {
                    if let s = store.current { SiteView(site: s, wide: $wide).id(s.id).transition(.melt) } else { AddSite().transition(.melt) }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity).overlay(alignment: .bottom) { Said() }.pane().padding(9)
            }
            .animation(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? nil : .flow, value: store.selected)
        }
        .ignoresSafeArea().background(Setup())
        .onGeometryChange(for: CGSize.self) { $0.size } action: { size = $0 }
        .onContinuousHover { if case .active(let at) = $0 { Tide.shared.point(at, in: size) } else { Tide.shared.point(nil, in: size) } }
        .onChange(of: mood, initial: true) { Tide.shared.mood(store.current?.report) }
        .onReceive(NSApplication.shared.publisher(for: \.effectiveAppearance)) { night = $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua }
        .foregroundStyle(Color.ink).preferredColorScheme(.dark)
        #if SNAP
        .task { await Snap.run(store) }
        #endif
    }
}

/// A window with no bar across its top, so the light reaches every edge.
private struct Setup: NSViewRepresentable {
    final class Finder: NSView {
        override func viewDidMoveToWindow() {
            guard let w = window else { return }
            w.titlebarAppearsTransparent = true; w.titleVisibility = .hidden; w.titlebarSeparatorStyle = .none
            w.styleMask.insert(.fullSizeContentView); w.isMovableByWindowBackground = true
            // An empty toolbar is what gives a window the larger corners and sets its three buttons in from the edge.
            if w.toolbar == nil { let t = NSToolbar(identifier: "none"); t.displayMode = .iconOnly; w.toolbar = t; w.toolbarStyle = .unified }
        }
    }
    func makeNSView(context: Context) -> NSView { Finder() }
    func updateNSView(_ v: NSView, context: Context) {}
}

func visit(_ address: String) { if let u = URL(string: address) { NSWorkspace.shared.open(u) } }

// ── The far left: where to look ──

struct Rail: View {
    @EnvironmentObject var store: Store
    @Namespace private var space
    private var report: Report? { store.current?.report }
    private func symbol(_ t: Tab) -> String { switch t { case .overview: "square.grid.2x2"; case .issues: "wrench.and.screwdriver"; case .pages: "doc.text" } }
    var body: some View {
        VStack(spacing: 14) {
            Button { store.selected = nil } label: { Image(nsImage: Plane.image(27)).foregroundStyle(.white).frame(width: 46, height: 46) }
                .buttonStyle(Press()).help("Add a website").accessibilityLabel("Add a website")
            ForEach(Tab.allCases, id: \.self) { t in
                let on = store.tab == t && report != nil
                Button { moving { store.tab = t } } label: {
                    VStack(spacing: 4) {
                        ZStack {
                            if on { Circle().fill(.white.opacity(0.16)).overlay(Circle().strokeBorder(LinearGradient(colors: [.white.opacity(0.7), .white.opacity(0.12), .white.opacity(0.4)], startPoint: .top, endPoint: .bottom), lineWidth: 1)).matchedGeometryEffect(id: "on", in: space) }
                            Image(systemName: symbol(t)).font(.system(size: 17, weight: .regular))
                        }
                        .frame(width: 44, height: 44)
                        .overlay(alignment: .topTrailing) {
                            if t == .issues, let n = report?.toFix, n > 0 {
                                Text(n > 99 ? "99+" : "\(n)").font(.system(size: 10.5, weight: .bold)).monospacedDigit().contentTransition(.numericText()).foregroundStyle(Color.night)
                                    .padding(.horizontal, 5).frame(minWidth: 18, minHeight: 18).background((report?.errors ?? 0) > 0 ? Color.alarm : .amber, in: Capsule()).offset(x: 3, y: 0)
                            }
                        }
                        Text(t.rawValue).font(.system(size: 10.5, weight: on ? .semibold : .medium)).foregroundStyle(on ? Color.ink : .dim)
                    }
                    .opacity(report == nil ? 0.45 : 1)
                }
                .buttonStyle(Press()).disabled(report == nil).accessibilityLabel(t == .issues ? "Issues, \(report?.toFix ?? 0) to fix" : t.rawValue).accessibilityAddTraits(on ? .isSelected : [])
            }
            Spacer()
            SettingsLink { Label("Settings", systemImage: "gearshape") }.buttonStyle(RoundButton(size: 38)).help("Settings")
        }
        .animation(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? nil : .flow, value: store.tab)
        .padding(.top, 56).padding(.bottom, 18).frame(width: 84)
    }
}

// ── The websites ──

struct Sites: View {
    @EnvironmentObject var store: Store
    private var groups: [(String, [Website])] {
        let bad = store.sites.filter { $0.problem != nil || ($0.report?.toFix ?? 0) > 0 }, fine = store.sites.filter { $0.problem == nil && $0.report?.toFix == 0 }
        return [("Needs you", bad), ("In good shape", fine), ("Not checked yet", store.sites.filter { $0.problem == nil && $0.report == nil })].filter { !$0.1.isEmpty }
    }
    private var near: [Store.Nearby] { store.nearby.filter { n in !store.sites.contains { $0.host == "localhost:\(n.port)" } } }
    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                Spacer()
                Button { store.asked += 1 } label: { Label("Find anything", systemImage: "magnifyingglass") }.help("Find anything (⌘K)")
                Button { store.selected = nil } label: { Label("Add a website", systemImage: "plus") }.help("Add a website (⌘N)")
            }
            .buttonStyle(RoundButton()).padding(.top, 60).padding(.trailing, 6)
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    ForEach(groups, id: \.0) { name, some in
                        section(name) {
                            Rows(items: some, id: \.id, chosen: store.selected, line: nil, press: { store.selected = $0.id }) { s in SiteRow(site: s, progress: store.progress[s.id]).contextMenu { menu(s) } }
                        }
                    }
                    if !near.isEmpty {
                        section("Running on this Mac") {
                            Rows(items: near, id: \.port, chosen: nil, line: nil, press: { n in Task { _ = await store.add("http://localhost:\(n.port)") } }) { n in
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(verbatim: "localhost:\(n.port)").fontWeight(.medium).monospacedDigit()
                                    Text(n.title.isEmpty ? "Click to check it" : n.title).font(.system(size: 11)).foregroundStyle(Color.dim).lineLimit(1)
                                }
                                .padding(.horizontal, 10).padding(.vertical, 8)
                            }
                        }
                    }
                }
                .padding(.vertical, 16)
            }
            .scrollIndicators(.never).fades(top: 14, bottom: 30)
            .modifier(Arrows(ids: groups.flatMap { $0.1.map(\.id) }, at: store.selected) { store.selected = $0 })
        }
        .task { await store.lookNearby() }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in Task { await store.lookNearby() } }
    }
    private func section<C: View>(_ name: String, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 6) { Text(name).font(.system(size: 12, weight: .medium)).foregroundStyle(Color.dim).padding(.leading, 10).accessibilityAddTraits(.isHeader); content() }
    }
    @ViewBuilder private func menu(_ s: Website) -> some View {
        Button("Check again") { store.check(s.id) }
        Button("Open in browser") { visit(s.address) }
        Divider()
        Button("Remove") { store.remove(s.id) }
    }
}

struct SiteRow: View {
    var site: Website; var progress: String?
    private var dot: Color { site.problem != nil ? .alarm : site.report.map { $0.errors > 0 ? .alarm : $0.warnings > 0 ? .amber : .leaf } ?? .faint }
    var body: some View {
        HStack(spacing: 10) {
            SiteIcon(site: site, size: 30)
            VStack(alignment: .leading, spacing: 2) {
                Text(site.name).fontWeight(.medium).lineLimit(1).truncationMode(.middle)
                HStack(spacing: 5) {
                    if progress == nil {
                        Circle().fill(dot).frame(width: 6, height: 6).shadow(color: dot.opacity(0.9), radius: 4)
                        Text(status(site, nil)).foregroundStyle(Color.dim).contentTransition(.numericText())
                    } else { Text(status(site, progress)).modifier(Shimmer()) }
                }
                .font(.system(size: 11)).lineLimit(1).monospacedDigit()
            }
            Spacer(minLength: 0)
            if site.daily && progress == nil { Image(systemName: "clock").font(.system(size: 11)).foregroundStyle(Color.dim).help("Checked every day").accessibilityLabel("Checked every day") }
        }
        .padding(.horizontal, 10).padding(.vertical, 8).accessibilityElement(children: .combine)
    }
}

/// A short message that goes away by itself.
struct Said: View {
    @EnvironmentObject var store: Store
    var body: some View {
        ZStack {
            if let text = store.said {
                Text(text).font(.system(size: 13, weight: .medium)).foregroundStyle(Color.ink).fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 20).padding(.vertical, 13).glass(RoundedRectangle(cornerRadius: 22, style: .continuous), dark: 0.78)
                    .shadow(color: .black.opacity(0.25), radius: 22, y: 10).frame(maxWidth: 500).padding(.bottom, 92)
                    .task(id: text) {
                        AccessibilityNotification.Announcement(text).post()
                        try? await Task.sleep(for: .seconds(text.count > 90 ? 8 : 4)); if store.said == text { store.said = nil }
                    }
                    .onTapGesture { store.said = nil }.transition(.melt)
            }
        }
        .animation(.flow, value: store.said)
    }
}

// ── One website ──

struct SiteView: View {
    @EnvironmentObject var store: Store
    var site: Website
    @Binding var wide: Bool
    @State private var now = Date()
    @State private var turn = 0.0

    private var line: String? { site.checkedAt.map { "Checked \(ago($0, now))" } }
    var body: some View {
        ZStack(alignment: .bottom) {
            VStack(spacing: 0) {
                bar
                ZStack {
                    if let r = site.report {
                        VStack(spacing: 0) {
                            if let p = site.problem { Banner(text: p + " This is from the last check.") }
                            ZStack {
                                switch store.tab {
                                case .overview: Overview(site: site, report: r).transition(.melt)
                                case .issues: Issues(report: r).transition(.melt)
                                case .pages: Pages(site: site, report: r).transition(.melt)
                                }
                            }
                            .animation(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? nil : .flow, value: store.tab)
                        }
                        .transition(.melt)
                    } else if let p = store.progress[site.id] { Reading(site: site, progress: p).transition(.melt) } else { Unread(site: site).transition(.melt) }
                }
                .animation(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? nil : .flow, value: site.report == nil)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            if site.report != nil { Ask(site: site).padding(12) }
        }
        .onReceive(Timer.publish(every: 60, on: .main, in: .common).autoconnect()) { now = $0 }
    }

    private var bar: some View {
        HStack(spacing: 11) {
            Button { moving { wide.toggle() } } label: { Label(wide ? "Hide websites" : "Show websites", systemImage: "sidebar.left") }.buttonStyle(RoundButton()).help(wide ? "Hide websites" : "Show websites")
            if site.report != nil {
                VStack(alignment: .leading, spacing: 1) {
                    Text(site.name).font(.system(size: 14, weight: .semibold)).lineLimit(1).truncationMode(.middle)
                    ZStack(alignment: .leading) {
                        if let p = store.progress[site.id] { Text(p == "Waiting" ? "Waiting its turn" : "Reading \(store.reading ?? site.name)").modifier(Shimmer()).transition(.melt) }
                        else if let line { Text(line).foregroundStyle(Color.dim).transition(.melt) }
                    }
                    .font(.system(size: 11.5)).lineLimit(1).truncationMode(.middle).animation(.flow, value: store.isChecking(site.id))
                }
            }
            Spacer()
            if let r = site.report {
                if let p = store.progress[site.id], p != "Waiting" { HStack(spacing: 9) { Logo(size: 19, flying: true); Text(p).font(.system(size: 12)).monospacedDigit().contentTransition(.numericText()).foregroundStyle(Color.dim) }.padding(.trailing, 4).transition(.melt) }
                Menu {
                    Button("Copy the report") { store.copy(r.text, "Report copied.") }
                    Button("Save the report…") { save(r) }
                    Divider()
                    Button("Open the website") { visit(r.origin) }
                } label: { Image(systemName: "square.and.arrow.up").font(.system(size: 14, weight: .medium)).foregroundStyle(Color.ink).offset(y: -1) }
                .menuStyle(.button).buttonStyle(RoundButton()).menuIndicator(.hidden).fixedSize().help("Copy or save the report").accessibilityLabel("Share")
                Button { store.check(site.id) } label: { Image(systemName: "arrow.clockwise").rotationEffect(.degrees(turn)) }
                    .buttonStyle(RoundButton()).help("Check again (⌘R)").accessibilityLabel("Check again").disabled(store.isChecking(site.id))
                    .onChange(of: store.isChecking(site.id)) { _, on in if on { moving(.spring(response: 0.9, dampingFraction: 0.7)) { turn += 360 } } }
            }
        }
        .animation(.flow, value: store.isChecking(site.id)).padding(.horizontal, 16).frame(height: 60)
    }

    private func save(_ r: Report) {
        let p = NSSavePanel()
        p.nameFieldStringValue = "SEO report \(r.host.replacingOccurrences(of: ":", with: "-")).md"
        if p.runModal() == .OK, let u = p.url { do { try r.text.write(to: u, atomically: true, encoding: .utf8); store.said = "Report saved." } catch { store.said = "The report couldn't be saved there." } }
    }
}

func ago(_ at: Date, _ now: Date) -> String { max(now, Date()).timeIntervalSince(at) < 60 ? "just now" : at.formatted(.relative(presentation: .named)) }

struct Banner: View {
    var text: String
    var body: some View {
        HStack(spacing: 8) { Mark(severity: .warning); Text(text).fixedSize(horizontal: false, vertical: true) }
            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.vertical, 11).background(Color.amber.opacity(0.16), in: RoundedRectangle(cornerRadius: 12, style: .continuous)).padding(.horizontal, 24).padding(.bottom, 10)
    }
}

/// The first check: the plane flies, and a bar rises for each page as it's read.
struct Reading: View {
    @EnvironmentObject var store: Store
    var site: Website; var progress: String
    private var count: (Int, Int)? {
        let n = progress.split(separator: " ").compactMap { Int($0) }
        return n.count == 2 ? (n[0], n[1]) : nil
    }
    var body: some View {
        VStack(spacing: 0) {
            Logo(size: 136, flying: true)
            Text("Reading \(site.name)").heading(32).lineLimit(1).truncationMode(.middle).modifier(Shimmer()).padding(.top, 38)
            Text(store.reading ?? (progress == "Waiting" ? "Waiting for another check to finish" : "Finding its pages")).font(.system(size: 14)).foregroundStyle(Color.dim).lineLimit(1).truncationMode(.middle)
                .id(store.reading).transition(.melt).frame(height: 22).padding(.top, 8)
            HStack(alignment: .bottom, spacing: 5) {
                ForEach(0..<max(count?.1 ?? 24, 1), id: \.self) { i in
                    let done = i < (count?.0 ?? 0)
                    Capsule().fill(.white.opacity(done ? 0.85 : 0.16)).frame(maxWidth: 9).frame(height: done ? 34 : 9).shadow(color: .white.opacity(done ? 0.35 : 0), radius: 8)
                }
            }
            .frame(maxWidth: 460).frame(height: 40, alignment: .bottom).padding(.top, 34).accessibilityHidden(true)
            Text(count.map { "\($0.0) of \($0.1) pages" } ?? " ").font(.system(size: 13)).monospacedDigit().contentTransition(.numericText()).foregroundStyle(Color.dim).padding(.top, 16)
        }
        .animation(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? nil : .flow, value: progress).animation(.glide, value: store.reading)
        .padding(40).padding(.bottom, 40).frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct Unread: View {
    @EnvironmentObject var store: Store
    var site: Website
    var body: some View {
        VStack(spacing: 0) {
            Text(site.problem == nil ? "\(site.name) hasn't been checked yet" : "\(site.name) couldn't be read").heading(28).multilineTextAlignment(.center)
            if let p = site.problem {
                Text(p).foregroundStyle(Color.dim).multilineTextAlignment(.center).padding(.top, 10)
                Text(site.address.contains("localhost") ? "Check that it's running, then try again." : "Check the address and that the site is up, then try again.").foregroundStyle(Color.dim).padding(.top, 4)
            }
            HStack(spacing: 10) { Button(site.problem == nil ? "Check it" : "Try again") { store.check(site.id) }.buttonStyle(InkButton()); Button("Remove") { store.remove(site.id) }.buttonStyle(QuietButton()) }.padding(.top, 24)
        }
        .frame(maxWidth: 460).padding(40).padding(.bottom, 60).frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct AddSite: View {
    @EnvironmentObject var store: Store
    @State private var text = ""
    @State private var wrong: String?
    @FocusState private var typing: Bool
    @State private var tall: CGFloat = 700
    private var empty: Bool { text.trimmingCharacters(in: .whitespaces).isEmpty }

    private func go(_ raw: String) { Task { wrong = await store.add(raw) } }
    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                Spacer(minLength: 0)
                Logo(size: 104)
                Text("See your website\nthe way Google does").heading(46, 520).multilineTextAlignment(.center).lineSpacing(-2).padding(.top, 34)
                Text("Populr reads your pages and shows you what's worth fixing.").font(.system(size: 15)).foregroundStyle(Color.dim).multilineTextAlignment(.center).padding(.top, 14)
                HStack(spacing: 10) {
                    Image(systemName: "globe").foregroundStyle(Color.dim)
                    TextField("", text: $text, prompt: Text("example.com").foregroundStyle(Color.faint)).textFieldStyle(.plain).font(.system(size: 16)).foregroundStyle(Color.ink)
                        .focused($typing).onSubmit { go(text) }.accessibilityLabel("Website address").autocorrectionDisabled().onChange(of: text) { Tide.shared.stir(); wrong = nil }
                    Button("Check it") { go(text) }.buttonStyle(InkButton(large: true)).disabled(empty)
                }
                .padding(.leading, 20).padding(.trailing, 8).frame(maxWidth: 480).frame(height: 54).glass(Capsule(), dark: 0.18).padding(.top, 32)
                Text(wrong ?? "No account needed. Pages are read from this Mac, and nothing is sent to Populr.")
                    .font(.system(size: 12, weight: wrong == nil ? .regular : .semibold)).foregroundStyle(wrong == nil ? Color.dim : .amber).multilineTextAlignment(.center).padding(.top, 16)
                Spacer(minLength: 40)
                HStack(alignment: .top, spacing: 14) {
                    about("magnifyingglass", "On Google", "The title and text people see, and what stops a page from showing up.")
                    about("link", "When someone shares it", "The picture and words that appear on WhatsApp, LinkedIn and X.")
                    about("sparkles", "In AI answers", "What ChatGPT and other assistants can read, and what they can't.")
                }
                .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: 900).padding(.horizontal, 28).padding(.top, 56).padding(.bottom, 28).frame(maxWidth: .infinity, minHeight: tall)
        }
        .scrollBounceBehavior(.basedOnSize).scrollIndicators(.never).onGeometryChange(for: CGFloat.self) { $0.size.height } action: { tall = $0 }
        .task {
            #if !SNAP
            typing = true
            #endif
            await store.lookNearby()
        }
    }
    private func about(_ symbol: String, _ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Image(systemName: symbol).font(.system(size: 14, weight: .medium)).foregroundStyle(Color.leaf).frame(height: 18).padding(.bottom, 4).accessibilityHidden(true)
            Text(title).heading(15)
            Text(text).font(.system(size: 12.5)).foregroundStyle(Color.dim).lineSpacing(2).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).padding(16).card()
    }
}

// ── The bar at the bottom: go to anything, or check another website ──

struct Ask: View {
    @EnvironmentObject var store: Store
    var site: Website
    @State private var text = ""
    @State private var at = 0
    @FocusState private var typing: Bool

    private struct Hit: Equatable { var id: String; var symbol: String; var title: String; var more: String; var color = Color.dim }
    private var words: String { text.trimmingCharacters(in: .whitespaces) }
    private var address: Bool { words.range(of: #"^(https?://)?(localhost|([a-z0-9-]+\.)+[a-z]{2,})(:\d+)?(/\S*)?$"#, options: [.regularExpression, .caseInsensitive]) != nil }
    private var hits: [Hit] {
        guard !words.isEmpty, let r = site.report else { return [] }
        let has = { (s: String) in s.localizedCaseInsensitiveContains(words) }
        var found: [Hit] = store.sites.filter { $0.id != site.id && has($0.host) }.prefix(2).map { Hit(id: "site:\($0.id)", symbol: "globe", title: $0.name, more: status($0, nil)) }
        if address && !store.sites.contains(where: { $0.host == words || $0.name == words }) { found.append(Hit(id: "check", symbol: "arrow.up.right", title: "Check \(words)", more: "Another website", color: .leaf)) }
        found += r.groups.filter { has($0.label) || has($0.why) }.prefix(3).map { Hit(id: "issue:\($0.id)", symbol: $0.severity.symbol, title: $0.label, more: $0.place, color: $0.severity.color) }
        found += r.pages.filter { has($0.path) || has($0.shown) }.prefix(4).map { Hit(id: "page:\($0.path)", symbol: "doc.text", title: $0.path == "/" ? "Home page" : $0.path, more: $0.toFix == 0 ? "Nothing to fix" : "\($0.toFix) to fix") }
        return Array(found.prefix(6))
    }
    private func open(_ h: Hit) {
        let what = String(h.id.drop { $0 != ":" }.dropFirst()), typed = words
        done()
        if h.id == "check" { Task { if let wrong = await store.add(typed) { store.said = wrong } } }
        else if h.id.hasPrefix("site:") { store.selected = UUID(uuidString: what) }
        else { moving { if h.id.hasPrefix("issue:") { store.show(issue: what) } else { store.show(page: what) } } }
    }
    private func done() { text = ""; at = 0; typing = false }

    var body: some View {
        let hits = hits, lit = typing || !text.isEmpty
        VStack(spacing: 8) {
            if !words.isEmpty {
                VStack(spacing: 0) {
                    if hits.isEmpty { Text("Nothing on this site matches. Type a full address to check another one.").foregroundStyle(Color.dim).frame(maxWidth: .infinity, alignment: .leading).padding(14) }
                    Rows(items: hits, id: \.id, chosen: hits.indices.contains(at) ? hits[at].id : nil, line: nil, radius: 11, press: open) { h in
                        HStack(spacing: 11) {
                            Image(systemName: h.symbol).font(.system(size: 13)).foregroundStyle(h.color).frame(width: 18)
                            Text(h.title).fontWeight(.medium).lineLimit(1).truncationMode(.middle)
                            Spacer(minLength: 12)
                            Text(h.more).font(.system(size: 12)).foregroundStyle(Color.dim).lineLimit(1)
                        }
                        .padding(.horizontal, 12).frame(height: 38)
                    }
                }
                .padding(6).background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 18, style: .continuous)).background(Color.night.opacity(0.7), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color.edge, lineWidth: 1)).shadow(color: .black.opacity(0.3), radius: 26, y: 12).transition(.melt)
            }
            HStack(spacing: 11) {
                Image(systemName: "magnifyingglass").font(.system(size: 14, weight: .medium)).foregroundStyle(Color.dim)
                TextField("", text: $text, prompt: Text("Find a page or a problem, or type a website to check").foregroundStyle(Color.dim)).textFieldStyle(.plain).font(.system(size: 14)).foregroundStyle(Color.ink).focused($typing).autocorrectionDisabled()
                    .accessibilityLabel("Find a page or a problem, or type a website to check")
                    .onSubmit { if hits.indices.contains(at) { open(hits[at]) } }.onChange(of: text) { at = 0; Tide.shared.stir() }
                    .onKeyPress(.downArrow) { at = min(at + 1, max(0, hits.count - 1)); return .handled }.onKeyPress(.upArrow) { at = max(at - 1, 0); return .handled }.onKeyPress(.escape) { done(); return .handled }
                if text.isEmpty { Text("⌘K").font(.system(size: 12, weight: .medium)).foregroundStyle(Color.faint) }
                else { Button { if hits.indices.contains(at) { open(hits[at]) } } label: { Image(systemName: "arrow.up").font(.system(size: 13, weight: .bold)).foregroundStyle(Color.night).frame(width: 30, height: 30).background(.white.opacity(hits.isEmpty ? 0.4 : 0.95), in: Circle()) }.buttonStyle(Press()).disabled(hits.isEmpty).accessibilityLabel("Open").transition(.scale.combined(with: .opacity)) }
            }
            .padding(.leading, 18).padding(.trailing, text.isEmpty ? 18 : 9).frame(height: 48).glass(Capsule(), dark: lit ? 0.62 : 0.5)
            .overlay(Capsule().strokeBorder(.white.opacity(lit ? 0.45 : 0), lineWidth: 1))
        }
        .frame(maxWidth: lit ? 620 : 470).animation(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? nil : .flow, value: lit).animation(.glide, value: hits.count).animation(.glide, value: text.isEmpty)
        .onChange(of: store.asked) { typing = true }
        #if SNAP
        .onReceive(Snap.typed) { text = $0 }
        #endif
    }
}
