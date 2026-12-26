import SwiftUI

struct Main: View {
    @EnvironmentObject var store: Store
    var body: some View {
        NavigationSplitView {
            List(selection: $store.selected) {
                Section("Websites") {
                    ForEach(store.sites) { s in
                        SiteRow(site: s, progress: store.progress[s.id]).tag(s.id)
                            .contextMenu {
                                Button("Check again") { store.check(s.id) }
                                Button("Open in browser") { if let u = URL(string: s.address) { NSWorkspace.shared.open(u) } }
                                Divider()
                                Button("Remove") { store.remove(s.id) }
                            }
                    }
                }
            }
            .navigationSplitViewColumnWidth(min: 200, ideal: 230, max: 320)
            .safeAreaInset(edge: .bottom) {
                Button { store.selected = nil } label: { Label("Add a website", systemImage: "plus").frame(maxWidth: .infinity, alignment: .leading) }
                    .buttonStyle(.plain).foregroundStyle(.secondary).padding(.horizontal, 18).padding(.vertical, 12)
            }
        } detail: {
            if let s = store.current { SiteView(site: s).id(s.id) } else { AddSite() }
        }
        .overlay(alignment: .bottom) { Said() }
        #if SNAP
        .task { await Snap.run(store) }
        #endif
    }
}

/// A short message that goes away by itself.
struct Said: View {
    @EnvironmentObject var store: Store
    var body: some View {
        if let text = store.said {
            Text(text).font(.callout).padding(.horizontal, 16).padding(.vertical, 10)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 10)).overlay(RoundedRectangle(cornerRadius: 10).stroke(Color.hairline))
                .frame(maxWidth: 460).padding(.bottom, 20)
                .task(id: text) { try? await Task.sleep(for: .seconds(text.count > 90 ? 8 : 4)); if store.said == text { store.said = nil } }
                .onTapGesture { store.said = nil }
        }
    }
}

struct SiteRow: View {
    var site: Website; var progress: String?
    var body: some View {
        HStack(spacing: 10) {
            Text(site.host.replacingOccurrences(of: "www.", with: "").prefix(1).uppercased())
                .font(.system(size: 12, weight: .semibold)).frame(width: 26, height: 26).background(Color.primary.opacity(0.07), in: RoundedRectangle(cornerRadius: 7))
            VStack(alignment: .leading, spacing: 1) {
                Text(site.host).lineLimit(1).truncationMode(.middle)
                Text(status(site, progress)).font(.caption).foregroundStyle(.secondary).lineLimit(1).monospacedDigit()
            }
            Spacer(minLength: 0)
            if progress != nil { ProgressView().controlSize(.small) }
        }
        .padding(.vertical, 3).accessibilityElement(children: .combine)
    }
}

struct AddSite: View {
    @EnvironmentObject var store: Store
    @State private var text = ""
    @State private var wrong: String?
    @FocusState private var typing: Bool

    private func go(_ raw: String) { Task { wrong = await store.add(raw) } }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("See your website the way Google does").font(.system(size: 26, weight: .semibold))
            Text("Populr reads each page, shows what Google and AI assistants get from it, and lists what's worth fixing.")
                .foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true).padding(.top, 8)
            HStack(spacing: 10) {
                TextField("example.com", text: $text).textFieldStyle(.roundedBorder).controlSize(.large).focused($typing).onSubmit { go(text) }.accessibilityLabel("Website address")
                Button("Check it") { go(text) }.buttonStyle(.borderedProminent).controlSize(.large).disabled(text.trimmingCharacters(in: .whitespaces).isEmpty)
            }
            .padding(.top, 24)
            if let wrong { Text(wrong).font(.callout).foregroundStyle(.red).padding(.top, 8) }
            Text("No account needed. The site is read from this Mac, and nothing is sent to Populr.").font(.callout).foregroundStyle(.secondary).padding(.top, 12)
            if !store.nearby.isEmpty {
                Text("Running on this Mac").font(.headline).padding(.top, 32)
                VStack(spacing: 0) {
                    ForEach(store.nearby) { n in
                        Button { go("http://localhost:\(n.port)") } label: {
                            HStack { Text(verbatim: "localhost:\(n.port)").monospacedDigit(); Text(n.title).foregroundStyle(.secondary).lineLimit(1); Spacer(); Image(systemName: "chevron.right").font(.caption).foregroundStyle(.tertiary) }
                                .padding(.horizontal, 14).padding(.vertical, 10).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        if n != store.nearby.last { Divider().padding(.leading, 14) }
                    }
                }
                .card().padding(.top, 10)
            }
        }
        .frame(maxWidth: 520).padding(40).frame(maxWidth: .infinity, maxHeight: .infinity)
        .task {
            #if !SNAP
            typing = true
            #endif
            await store.lookNearby()
        }
        .navigationTitle("Add a website")
    }
}

struct SiteView: View {
    @EnvironmentObject var store: Store
    var site: Website
    @State private var tab = Tab.fix
    @State private var page: String?
    enum Tab: String, CaseIterable { case fix = "To fix", pages = "Pages" }

    var body: some View {
        Group {
            if let r = site.report {
                VStack(spacing: 0) {
                    Header(site: site, report: r, tab: $tab)
                    Divider()
                    if let p = site.problem { Banner(text: p + " This is from the last check.") }
                    switch tab {
                    case .fix: Problems(report: r) { page = $0; tab = .pages }.id(site.checkedAt)
                    case .pages: Pages(report: r, picked: $page)
                    }
                }
            } else if store.isChecking(site.id) {
                VStack(spacing: 14) { ProgressView(); Text("Reading \(site.host)").font(.headline); Text(store.progress[site.id] ?? "").foregroundStyle(.secondary).monospacedDigit() }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                VStack(spacing: 14) {
                    Text(site.problem ?? "\(site.host) hasn't been checked yet.").font(.headline).multilineTextAlignment(.center)
                    if site.problem != nil { Text(site.address.contains("localhost") ? "Check that it's running." : "Check the address, and that the site is up.").foregroundStyle(.secondary) }
                    HStack { Button("Check again") { store.check(site.id) }.buttonStyle(.borderedProminent); Button("Remove") { store.remove(site.id) } }
                }
                .padding(40).frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .navigationTitle(site.host)
        #if SNAP
        .onAppear { if Snap.env["POPULR_SNAP_TAB"] == "pages" { tab = .pages } }
        #endif
        .toolbar {
            ToolbarItemGroup {
                if let r = site.report {
                    if !r.groups.isEmpty {
                        Button { store.copy(r.prompt, "Copied. Paste it into Claude Code, Cursor, Codex or any other AI that can edit your site.") } label: { Label("Copy fixes for AI", systemImage: "sparkles") }
                            .help("Copy instructions an AI can follow to fix everything").labelStyle(.titleAndIcon)
                    }
                    Menu {
                        Button("Copy the report") { store.copy(r.text, "Report copied.") }
                        Button("Save the report…") { save(r) }
                        Button("Open the website") { if let u = URL(string: r.origin) { NSWorkspace.shared.open(u) } }
                    } label: { Label("Share", systemImage: "square.and.arrow.up") }
                }
                Button { store.check(site.id) } label: { Label("Check again", systemImage: "arrow.clockwise") }.help("Check again").disabled(store.isChecking(site.id))
            }
        }
    }

    private func save(_ r: Report) {
        let p = NSSavePanel()
        p.nameFieldStringValue = "SEO report \(r.host.replacingOccurrences(of: ":", with: "-")).md"
        if p.runModal() == .OK, let u = p.url { do { try r.text.write(to: u, atomically: true, encoding: .utf8); store.said = "Report saved." } catch { store.said = "The report couldn't be saved there." } }
    }
}

struct Header: View {
    @EnvironmentObject var store: Store
    var site: Website; var report: Report; @Binding var tab: SiteView.Tab

    private var detail: String {
        if let p = store.progress[site.id] { return "Checking now, \(p.lowercasedFirst)" }
        let pages = "\(report.pages.count) page\(report.pages.count == 1 ? "" : "s") read" + (report.unread > 0 ? ", \(report.unread) more not read" : "")
        guard let at = site.checkedAt else { return pages }
        let ago = Date().timeIntervalSince(at) < 60 ? "just now" : at.formatted(.relative(presentation: .named))
        return "\(pages), \(ago)"
    }
    var body: some View {
        HStack(alignment: .center, spacing: 20) {
            VStack(alignment: .leading, spacing: 3) {
                Text("\(report.passed.formatted()) of \(report.run.formatted()) checks pass").font(.system(size: 20, weight: .semibold)).monospacedDigit()
                Text(detail).foregroundStyle(.secondary).monospacedDigit()
            }
            Spacer()
            if !report.local {
                Toggle("Check every day", isOn: Binding(get: { site.daily }, set: { on in Task { await store.setDaily(site.id, on) } })).toggleStyle(.switch).controlSize(.small)
                    .help("Checks this website once a day while Populr SEO is open, and tells you when something gets worse")
            }
            Picker("Show", selection: $tab) { ForEach(SiteView.Tab.allCases, id: \.self) { Text($0.rawValue).tag($0) } }.pickerStyle(.segmented).labelsHidden().fixedSize()
        }
        .padding(.horizontal, 28).padding(.vertical, 18)
    }
}

struct Banner: View {
    var text: String
    var body: some View {
        Label(text, systemImage: "exclamationmark.triangle").font(.callout).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 28).padding(.vertical, 10).background(Color.orange.opacity(0.12))
    }
}

struct Problems: View {
    @EnvironmentObject var store: Store
    var report: Report; var show: (String) -> Void
    private let names: [Severity: String] = [.error: "Fix first", .warning: "Worth fixing", .tip: "Small improvements"]

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 28) {
                if let c = report.changes, !(c.fixed.isEmpty && c.added.isEmpty && c.texts.isEmpty) { Changed(changes: c) }
                if report.toFix == 0 {
                    HStack(spacing: 12) {
                        Image(systemName: "checkmark.circle.fill").font(.title2).foregroundStyle(Color.leaf)
                        VStack(alignment: .leading, spacing: 2) { Text("Nothing to fix").font(.headline); Text(report.tips > 0 ? "There are a few small improvements below if you'd like them." : "Everything Populr looks at is in order.").foregroundStyle(.secondary) }
                    }
                }
                ForEach(Severity.allCases, id: \.self) { s in
                    let list = report.groups.filter { $0.severity == s }
                    if !list.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            HStack(spacing: 8) { Dot(severity: s); Text(names[s]!).font(.headline); Text("\(list.reduce(0) { $0 + $1.items.count })").foregroundStyle(.secondary).monospacedDigit() }
                            VStack(spacing: 0) {
                                ForEach(list) { g in
                                    ProblemRow(group: g, open: s == .error && list.count == 1, show: show)
                                    if g != list.last { Divider().padding(.leading, 16) }
                                }
                            }
                            .card()
                        }
                    }
                }
            }
            .frame(maxWidth: 760, alignment: .leading).padding(28).frame(maxWidth: .infinity)
        }
    }
}

struct Dot: View {
    var severity: Severity
    var body: some View { Circle().fill(severity == .error ? Color.red : severity == .warning ? Color.orange : Color.blue).frame(width: 8, height: 8).accessibilityHidden(true) }
}

struct ProblemRow: View {
    @EnvironmentObject var store: Store
    var group: Report.Group; @State var open: Bool; var show: (String) -> Void
    @State private var all = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { open.toggle() } label: {
                HStack {
                    Text(group.label).fontWeight(.medium)
                    Spacer()
                    Text(group.items.count == 1 ? (group.items[0].path ?? "Whole site") : "\(group.items.count) pages").foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle).monospacedDigit()
                    Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.tertiary).rotationEffect(.degrees(open ? 90 : 0))
                }
                .padding(.horizontal, 16).padding(.vertical, 12).contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityHint(open ? "Hides the details" : "Shows the details")
            if open {
                VStack(alignment: .leading, spacing: 12) {
                    Text("\(group.why) \(group.fix)").foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(Array(group.items.prefix(all ? 200 : 6).enumerated()), id: \.offset) { _, i in
                            HStack(alignment: .firstTextBaseline, spacing: 10) {
                                if let p = i.path { Button(p) { show(p) }.buttonStyle(.link).lineLimit(1).truncationMode(.middle).frame(width: 190, alignment: .leading) }
                                Text(i.found).textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
                            }
                        }
                        if group.items.count > 6 && !all { Button("Show \(group.items.count - 6) more") { all = true }.buttonStyle(.link) }
                    }
                    Button("Copy fix for AI") { store.copy(group.prompt, "Copied. Paste it into Claude Code, Cursor, Codex or any other AI that can edit your site.") }
                }
                .padding(.horizontal, 16).padding(.bottom, 16)
            }
        }
    }
}

struct Changed: View {
    var changes: Report.Changes
    private func line(_ k: Report.Kind) -> String {
        let on = k.paths.filter { $0 != "Whole site" }
        return k.label.lowercasedFirst + (on.isEmpty ? "" : " on \(on.prefix(4).joined(separator: ", "))\(on.count > 4 ? " and more" : "")")
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Since the last check").font(.headline)
            VStack(alignment: .leading, spacing: 10) {
                ForEach(Array(changes.added.enumerated()), id: \.offset) { _, k in Label { Text("New: \(line(k))") } icon: { Image(systemName: "plus.circle").foregroundStyle(k.severity == .tip ? Color.blue : Color.orange) } }
                ForEach(Array(changes.fixed.enumerated()), id: \.offset) { _, k in Label { Text("Fixed: \(line(k))") } icon: { Image(systemName: "checkmark.circle").foregroundStyle(Color.leaf) } }
                ForEach(Array(changes.texts.prefix(6).enumerated()), id: \.offset) { _, t in
                    Label { Text("\(t.what) on \(t.path) is now \(t.after.map { "“\($0)”" } ?? "missing")").lineLimit(2) } icon: { Image(systemName: "pencil").foregroundStyle(.secondary) }
                }
            }
            .padding(16).frame(maxWidth: .infinity, alignment: .leading).card()
        }
    }
}

struct Pages: View {
    var report: Report; @Binding var picked: String?
    private var sorted: [Report.Page] { report.pages.sorted { ($0.toFix, $1.path) > ($1.toFix, $0.path) } }
    var body: some View {
        HStack(spacing: 0) {
            List(sorted, selection: $picked) { p in
                HStack { Text(p.path).lineLimit(1).truncationMode(.middle); Spacer(); if p.toFix > 0 { Text("\(p.toFix)").foregroundStyle(.secondary).monospacedDigit() } }.tag(p.path).help(p.title ?? p.path)
            }
            .listStyle(.inset).frame(width: 260)
            Divider()
            if let p = report.pages.first(where: { $0.path == picked }) ?? sorted.first { PageView(page: p, origin: report.origin).id(p.path) }
        }
        .onAppear { if picked == nil { picked = sorted.first?.path } }
    }
}

struct PageView: View {
    var page: Report.Page; var origin: String
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 26) {
                HStack { Text(page.path).font(.headline).textSelection(.enabled); Spacer(); Button("Open in browser") { if let u = URL(string: page.url) { NSWorkspace.shared.open(u) } } }
                if !page.problems.isEmpty {
                    VStack(alignment: .leading, spacing: 12) {
                        ForEach(Array(page.problems.enumerated()), id: \.offset) { _, n in
                            HStack(alignment: .firstTextBaseline, spacing: 10) { Dot(severity: n.severity); VStack(alignment: .leading, spacing: 2) { Text(n.label).fontWeight(.medium); Text("\(n.found). \(n.fix)").foregroundStyle(.secondary).textSelection(.enabled).fixedSize(horizontal: false, vertical: true) } }
                        }
                    }
                }
                part("On Google") {
                    if let h = page.hidden { Text(h).foregroundStyle(.secondary) } else {
                        VStack(alignment: .leading, spacing: 5) {
                            HStack(spacing: 10) {
                                Text(page.name.prefix(1).uppercased()).font(.caption.weight(.semibold)).frame(width: 26, height: 26).background(Color.primary.opacity(0.08), in: Circle())
                                VStack(alignment: .leading, spacing: 0) { Text(page.name).font(.callout); Text(page.url).font(.caption).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle) }
                            }
                            Text(page.googleTitle).font(.system(size: 18)).foregroundStyle(Color(nsColor: .linkColor)).fixedSize(horizontal: false, vertical: true)
                            Text(page.googleText.isEmpty ? "Google will pick some text from the page." : page.googleText).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                            if page.borrowed && !page.googleText.isEmpty { Text("There's no description, so this is the first text on the page. Google picks its own.").font(.caption).foregroundStyle(.tertiary) }
                        }
                    }
                }
                part("When someone shares it") {
                    VStack(alignment: .leading, spacing: 0) {
                        ZStack {
                            Color.primary.opacity(0.05)
                            if let i = page.image, let u = URL(string: i) {
                                AsyncImage(url: u) { state in
                                    if let image = state.image { image.resizable().scaledToFill() } else if state.error != nil { Text("The picture didn't load").foregroundStyle(.secondary) } else { ProgressView().controlSize(.small) }
                                }
                            } else { Text("No picture").foregroundStyle(.secondary) }
                        }
                        .frame(maxWidth: .infinity).aspectRatio(1.91, contentMode: .fit).clipped()
                        VStack(alignment: .leading, spacing: 3) { Text(page.shareTitle).fontWeight(.semibold).lineLimit(2); if !page.shareText.isEmpty { Text(page.shareText).font(.callout).foregroundStyle(.secondary).lineLimit(2) } }.padding(14)
                    }
                    .frame(maxWidth: 420).clipShape(RoundedRectangle(cornerRadius: 10)).overlay(RoundedRectangle(cornerRadius: 10).stroke(Color.hairline))
                }
                part("What most AI assistants read") {
                    Text(page.reads.isEmpty ? "Almost nothing. This page is drawn by JavaScript, and most AI assistants don't run it." : page.reads + "…").foregroundStyle(.secondary).textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: 620, alignment: .leading).padding(28).frame(maxWidth: .infinity, alignment: .leading)
        }
    }
    private func part<C: View>(_ name: String, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 10) { Text(name).font(.headline); content() }
    }
}

extension View {
    func card() -> some View { background(Color.sheet, in: RoundedRectangle(cornerRadius: 10)).overlay(RoundedRectangle(cornerRadius: 10).stroke(Color.hairline)) }
}
