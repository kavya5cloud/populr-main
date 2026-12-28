import Charts
import SwiftUI

/// Everything about one website on one screen.
struct Overview: View {
    @EnvironmentObject var store: Store
    var site: Website; var report: Report
    @State private var width: CGFloat = 860

    private var checks: String {
        let pages = "\(report.pages.count) page\(report.pages.count == 1 ? "" : "s")"
        return "\(report.passed.formatted()) of \(report.run.formatted()) checks pass on \(pages)." + (report.unread > 0 ? " \(report.unread.formatted()) more weren't read." : "")
    }
    private var side: Bool { report.changes?.isEmpty == false || !report.local }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 34) {
                VStack(alignment: .leading, spacing: 20) {
                    HStack(alignment: .bottom, spacing: 18) {
                        VStack(alignment: .leading, spacing: 2) {
                            if report.toFix == 0 { Text("Nothing to fix").heading(56, 500) } else {
                                HStack(alignment: .firstTextBaseline, spacing: 12) {
                                    Text("\(report.toFix)").heading(88, 460).contentTransition(.numericText())
                                    Text(report.toFix == 1 ? "thing to fix" : "things to fix").heading(32, 480)
                                }
                                .accessibilityElement(children: .combine).frame(height: 84)
                            }
                            Text(checks).font(.system(size: 14)).foregroundStyle(Color.dim).monospacedDigit()
                        }
                        Spacer(minLength: 12)
                        if !report.groups.isEmpty {
                            Button("Copy fixes for AI") { store.copy(report.prompt, pasted) }.buttonStyle(InkButton(large: true)).help("Copy instructions an AI can follow to fix everything")
                        }
                    }
                    Skyline(pages: report.pages) { p in moving { store.show(page: p) } }
                }
                if width < 700 {
                    if !report.groups.isEmpty { fixes }
                    if side { aside }
                } else if !report.groups.isEmpty {
                    HStack(alignment: .top, spacing: 26) { fixes; if side { aside.frame(width: 268) } }
                }
                if let home = report.home { looks(home) }
                if width >= 700 && report.groups.isEmpty && side { aside }
            }
            .frame(maxWidth: 1040, alignment: .leading).padding(.horizontal, 28).padding(.top, 14).padding(.bottom, 104).frame(maxWidth: .infinity)
        }
        .scrollIndicators(.never).fades(top: 12, bottom: 84)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }

    // What to fix, worst first.
    private var fixes: some View {
        let first = report.groups.filter { $0.severity != .tip }, all = first.isEmpty ? report.groups : first
        // As long as the column beside it, so neither leaves a hole.
        let list = Array(all.prefix(width >= 700 && report.changes?.isEmpty == false && !report.local ? 8 : 5))
        return VStack(alignment: .leading, spacing: 12) {
            Head(text: first.isEmpty ? "Small improvements" : "Start here") {
                if report.groups.count > list.count { Button("See all") { moving { store.tab = .issues } }.buttonStyle(WordButton()) }
            }
            Rows(items: list, id: \.id, chosen: nil, line: 45, press: { g in moving { store.show(issue: g.id) } }) { g in
                HStack(spacing: 11) {
                    Mark(severity: g.severity)
                    Text(g.label).fontWeight(.medium).lineLimit(1)
                    Spacer(minLength: 16)
                    Text(g.place).foregroundStyle(Color.dim).lineLimit(1).truncationMode(.middle).monospacedDigit()
                    Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)).foregroundStyle(Color.faint)
                }
                .padding(.horizontal, 16).frame(height: 45)
            }
            .card()
        }
        .frame(maxWidth: .infinity)
    }

    private var aside: some View {
        VStack(alignment: .leading, spacing: 28) {
            if let c = report.changes, !c.isEmpty { Changed(changes: c) }
            if !report.local { Watch(site: site) }
        }
    }

    // The home page as its three readers see it.
    private func looks(_ p: Report.Page) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Head(text: p.path == "/" ? "How others see your home page" : "How others see \(p.path)") { Button("See every page") { moving { store.tab = .pages } }.buttonStyle(WordButton()) }
            let set = Group {
                Look(reader: .google, count: report.toFix(for: .google)) { GoogleResult(site: site, page: p).padding(16) }
                Look(reader: .share, count: report.toFix(for: .share)) { SharePicture(page: p, words: 2) }
                Look(reader: .ai, count: report.toFix(for: .ai)) { Read(page: p, lines: 9).padding(16) }
            }
            if width < 700 { VStack(spacing: 14) { set } } else { HStack(alignment: .top, spacing: 14) { set }.fixedSize(horizontal: false, vertical: true) }
        }
    }
}
let pasted = "Copied. Paste it into Claude Code, Cursor, Codex or any other AI that can edit your site."

/// One reader's view of a page. It lifts a little under the pointer.
private struct Look<C: View>: View {
    @EnvironmentObject var store: Store
    var reader: Reader; var count: Int
    @ViewBuilder var content: () -> C
    @State private var over = false
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                Text(reader.name).font(.system(size: 13, weight: .semibold))
                Spacer()
                if count == 0 { Label("Nothing to fix", systemImage: "checkmark").font(.system(size: 12)).foregroundStyle(Color.leaf).labelStyle(Tight()) }
                else { Button { moving { store.show(reader: reader) } } label: { HStack(spacing: 5) { Text("\(count) to fix").font(.system(size: 12, weight: .medium)).monospacedDigit(); Image(systemName: "chevron.right").font(.system(size: 9, weight: .semibold)) } }.buttonStyle(WordButton(color: .dim)) }
            }
            .padding(.horizontal, 16).frame(height: 42)
            Color.hairline.frame(height: 1)
            content()
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).card(lit: over)
        .offset(y: over ? -4 : 0).shadow(color: .black.opacity(over ? 0.25 : 0), radius: 18, y: 12)
        .onHover { h in moving { over = h && hovers } }
    }
}

struct Tight: LabelStyle { func makeBody(configuration c: Configuration) -> some View { HStack(spacing: 4) { c.icon.font(.system(size: 10, weight: .bold)); c.title } } }

/// One bar for every page. Taller means more to fix. They swell under the pointer, like the Dock.
struct Skyline: View {
    var pages: [Report.Page]; var open: (String) -> Void
    @State private var x: CGFloat?
    @State private var up = false
    private var most: Int { pages.map(\.toFix).max() ?? 0 }
    private var tall: CGFloat { most == 0 ? 64 : 150 }
    private var still: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }
    private func height(_ p: Report.Page) -> CGFloat { most == 0 ? 44 : p.toFix == 0 ? 16 : 34 + 78 * CGFloat(p.toFix) / CGFloat(most) }
    /// How high the label has to be to clear the bars it would cover.
    private func clear(_ i: Int, _ slot: CGFloat) -> CGFloat {
        let n = Int((90 / slot).rounded(.up)), near = max(0, i - n)...min(pages.count - 1, i + n)
        return near.map { k in height(pages[k]) + (most == 0 ? 14 : 22) * exp(-pow(CGFloat(k - i) * slot / max(slot * 1.5, 46), 2)) }.max() ?? 0
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 11) {
            GeometryReader { g in
                let slot = min(84, g.size.width / CGFloat(max(1, pages.count))), gap: CGFloat = slot > 40 ? 8 : slot > 14 ? 4 : 2
                let on = x.map { min(max(0, Int($0 / slot)), pages.count - 1) }
                ZStack(alignment: .bottomLeading) {
                    ForEach(Array(pages.enumerated()), id: \.element.id) { i, p in
                        let mid = (CGFloat(i) + 0.5) * slot, reach = max(slot * 1.5, 46)
                        let lift = x.map { exp(-pow(($0 - mid) / reach, 2)) } ?? 0
                        let worst = p.toFix == 0 ? nil : p.worst, colors = worst?.bar ?? Severity.clean
                        Button { open(p.path) } label: {
                            RoundedRectangle(cornerRadius: min(9, slot * 0.2), style: .continuous).fill(LinearGradient(colors: colors, startPoint: .top, endPoint: .bottom))
                                .overlay(RoundedRectangle(cornerRadius: min(9, slot * 0.2), style: .continuous).strokeBorder(.white.opacity(on == i ? 0.8 : 0.22), lineWidth: 1))
                                .shadow(color: worst == nil ? .white.opacity(0.3 * lift) : colors[1].opacity(0.42 + 0.3 * lift), radius: worst == nil ? 8 : 14, y: 3)
                                .frame(width: max(2, slot - gap), height: up ? height(p) + lift * (most == 0 ? 14 : 22) : 4)
                                .frame(width: slot, height: tall, alignment: .bottom).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain).offset(x: CGFloat(i) * slot).animation(still ? nil : .spring(response: 0.62, dampingFraction: 0.68).delay(Double(i) * min(0.03, 0.6 / Double(pages.count))), value: up)
                        .accessibilityLabel("\(p.path), \(p.toFix == 0 ? "nothing to fix" : "\(p.toFix) to fix")")
                    }
                    if let on, let p = pages.indices.contains(on) ? pages[on] : nil {
                        HStack(spacing: 7) { Text(p.path == "/" ? "Home page" : p.path).fontWeight(.semibold).lineLimit(1).truncationMode(.middle); Text(p.toFix == 0 ? "Nothing to fix" : "\(p.toFix) to fix").foregroundStyle(Color.night.opacity(0.75)) }
                            .font(.system(size: 12)).monospacedDigit().foregroundStyle(Color.night).fixedSize().padding(.horizontal, 11).frame(height: 26).background(.white.opacity(0.94), in: Capsule())
                            .alignmentGuide(.leading) { d in -min(max(0, (CGFloat(on) + 0.5) * slot - d.width / 2), max(0, g.size.width - d.width)) }
                            .offset(y: -(clear(on, slot) + 9)).allowsHitTesting(false).transition(.opacity).accessibilityHidden(true)
                    }
                }
                .frame(width: g.size.width, height: tall, alignment: .bottomLeading).contentShape(Rectangle())
                .onContinuousHover { h in
                    withAnimation(still ? nil : .interactiveSpring(response: 0.24, dampingFraction: 0.78)) { if case .active(let at) = h, at.x < slot * CGFloat(pages.count) { x = at.x } else { x = nil } }
                }
                #if SNAP
                .onReceive(Snap.pointed) { v in withAnimation(.glide) { x = v } }
                #endif
            }
            .frame(height: tall)
            LinearGradient(colors: [.white.opacity(0.4), .white.opacity(0.08)], startPoint: .leading, endPoint: .trailing).frame(height: 1)
            Text(most == 0 ? "One bar for each page, and all of them are in order." : "One bar for each page. Taller means more to fix.").font(.system(size: 12)).foregroundStyle(Color.dim)
        }
        .onAppear { up = true }
    }
}

extension Report.Changes { var isEmpty: Bool { fixed.isEmpty && added.isEmpty && texts.isEmpty } }

struct Changed: View {
    var changes: Report.Changes
    private func place(_ k: Report.Kind) -> String {
        let on = k.paths.filter { $0 != "Whole site" }
        return on.isEmpty ? "Whole site" : on.count == 1 ? on[0] : "\(on.count) pages"
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Head("Since the last check")
            VStack(alignment: .leading, spacing: 12) {
                ForEach(Array(changes.added.prefix(5).enumerated()), id: \.offset) { _, k in line("New: \(k.label.lowercasedFirst)", place(k), "plus.circle.fill", k.severity.color) }
                ForEach(Array(changes.fixed.prefix(5).enumerated()), id: \.offset) { _, k in line("Fixed: \(k.label.lowercasedFirst)", place(k), "checkmark.circle.fill", .leaf) }
                ForEach(Array(changes.texts.prefix(4).enumerated()), id: \.offset) { _, t in line("\(t.what) \(t.after == nil ? "removed" : t.before == nil ? "added" : "changed")", t.path, "pencil.circle.fill", .faint) }
            }
        }
    }
    private func line(_ text: String, _ place: String, _ symbol: String, _ color: Color) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: symbol).font(.system(size: 13)).foregroundStyle(color).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) { Text(text).fixedSize(horizontal: false, vertical: true); Text(place).font(.system(size: 12)).foregroundStyle(Color.faint).lineLimit(1).truncationMode(.middle) }
        }
    }
}

/// The daily check, and how the site has done over time.
struct Watch: View {
    @EnvironmentObject var store: Store
    var site: Website
    private var past: [Website.Past] { (site.history ?? []).suffix(60) }
    /// The last result still holds, so its line runs up to now.
    private var line: [Website.Past] { past + past.suffix(1).map { var p = $0; p.at = Date(); return p } }
    private var trend: String {
        guard let a = past.first, let b = past.last else { return "" }
        let since = Calendar.current.isDateInToday(a.at) ? "at \(a.at.formatted(date: .omitted, time: .shortened))" : "on \(a.at.formatted(.dateTime.day().month(.wide)))"
        return a.toFix == b.toFix ? "\(b.toFix) to fix, the same as \(since)" : "\(b.toFix) to fix, \(b.toFix < a.toFix ? "down" : "up") from \(a.toFix) \(since)"
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Head("Keep an eye on it")
            VStack(alignment: .leading, spacing: 0) {
                Toggle(isOn: Binding(get: { site.daily }, set: { on in Task { await store.setDaily(site.id, on) } })) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Check every day").fontWeight(.medium)
                        Text("Tells you when something gets worse.").font(.system(size: 12)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .toggleStyle(.switch).controlSize(.small).tint(Color.on).padding(16).help("Checks this website once a day while Populr SEO is open")
                if past.count > 1 {
                    Color.hairline.frame(height: 1)
                    VStack(alignment: .leading, spacing: 10) {
                        Chart(Array(line.enumerated()), id: \.offset) { _, p in
                            AreaMark(x: .value("When", p.at), y: .value("To fix", p.toFix)).interpolationMethod(.monotone).foregroundStyle(LinearGradient(colors: [.white.opacity(0.34), .white.opacity(0)], startPoint: .top, endPoint: .bottom))
                            LineMark(x: .value("When", p.at), y: .value("To fix", p.toFix)).interpolationMethod(.monotone).foregroundStyle(.white).lineStyle(.init(lineWidth: 2, lineCap: .round, lineJoin: .round))
                        }
                        .chartXAxis(.hidden).chartYAxis(.hidden).chartYScale(domain: 0...max(1, past.map(\.toFix).max() ?? 1)).frame(height: 56).shadow(color: .white.opacity(0.35), radius: 8)
                        Text(trend).font(.system(size: 12)).foregroundStyle(Color.dim).monospacedDigit().fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(16)
                }
            }
            .card()
        }
    }
}
