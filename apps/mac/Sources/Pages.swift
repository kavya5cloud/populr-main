import SwiftUI

/// Every page in a list, and the chosen one as others see it.
struct Pages: View {
    @EnvironmentObject var store: Store
    var site: Website; var report: Report
    @State private var find = ""
    @State private var by = Order.fixes
    @State private var down = true
    @Namespace private var space
    private enum Order: String, CaseIterable { case fixes = "To fix", path = "Address", title = "Title" }

    private var rows: [Report.Page] {
        let q = find.trimmingCharacters(in: .whitespaces)
        let some = q.isEmpty ? report.pages : report.pages.filter { $0.path.localizedCaseInsensitiveContains(q) || $0.shown.localizedCaseInsensitiveContains(q) }
        return some.sorted { a, b in
            switch by {
            case .fixes: a.toFix == b.toFix ? a.path < b.path : (a.toFix > b.toFix) == down
            case .path: (a.path.localizedStandardCompare(b.path) == .orderedAscending) == down
            case .title: a.shown == b.shown ? a.path < b.path : (a.shown.localizedStandardCompare(b.shown) == .orderedAscending) == down
            }
        }
    }
    var body: some View {
        let rows = rows, shown = report.pages.first { $0.path == store.page } ?? rows.first
        HStack(spacing: 0) {
            VStack(spacing: 10) {
                HStack(spacing: 8) {
                    Image(systemName: "line.3.horizontal.decrease").foregroundStyle(Color.dim).accessibilityHidden(true)
                    TextField("", text: $find, prompt: Text("Filter pages").foregroundStyle(Color.faint)).textFieldStyle(.plain).accessibilityLabel("Filter pages")
                    if !find.isEmpty { Button { find = "" } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(Color.dim) }.buttonStyle(.plain).accessibilityLabel("Clear") }
                    Text("\(rows.count) page\(rows.count == 1 ? "" : "s")").foregroundStyle(Color.dim).font(.system(size: 12)).monospacedDigit().contentTransition(.numericText())
                }
                .padding(.horizontal, 14).frame(height: 34).background(.white.opacity(0.09), in: Capsule()).overlay(Capsule().strokeBorder(Color.hairline, lineWidth: 1))
                HStack(spacing: 4) {
                    ForEach(Order.allCases, id: \.self) { o in
                        Button { moving(.glide) { if by == o { down.toggle() } else { by = o; down = true } } } label: {
                            HStack(spacing: 4) { Text(o.rawValue); if by == o { Image(systemName: "arrow.down").font(.system(size: 9, weight: .bold)).rotationEffect(.degrees(down ? 0 : 180)) } }
                                .font(.system(size: 12, weight: by == o ? .semibold : .medium)).foregroundStyle(by == o ? Color.ink : .dim).padding(.horizontal, 10).frame(height: 24)
                                .background { if by == o { Capsule().fill(.white.opacity(0.15)).matchedGeometryEffect(id: "by", in: space) } }.contentShape(Capsule())
                        }
                        .buttonStyle(.plain).accessibilityLabel("Sort by \(o.rawValue.lowercased())").accessibilityAddTraits(by == o ? .isSelected : [])
                    }
                    Spacer()
                }
                .padding(.leading, 2)
                ScrollViewReader { to in
                    ScrollView {
                        Rows(items: rows, id: \.path, chosen: shown?.path, line: nil, press: { p in moving { store.page = p.path } }) { p in
                            HStack(spacing: 10) {
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(p.path == "/" ? "Home page" : p.path).fontWeight(.medium).lineLimit(1).truncationMode(.middle)
                                    Text(p.title ?? "No title").font(.system(size: 11)).foregroundStyle(p.title == nil ? Color.alarm : .dim).lineLimit(1)
                                }
                                Spacer(minLength: 6)
                                if p.toFix > 0 { Text("\(p.toFix)").font(.system(size: 12, weight: .semibold)).monospacedDigit().foregroundStyle(Color.night).frame(minWidth: 22, minHeight: 22).background((p.worst ?? .tip).color, in: Capsule()).accessibilityLabel("\(p.toFix) to fix") }
                                else { Image(systemName: "checkmark").font(.system(size: 10, weight: .bold)).foregroundStyle(Color.leaf).frame(width: 22).accessibilityLabel("Nothing to fix") }
                            }
                            .padding(.horizontal, 12).padding(.vertical, 7)
                        }
                        .padding(.top, 6).padding(.bottom, 90)
                    }
                    .scrollIndicators(.never).fades(top: 8, bottom: 76)
                    .modifier(Arrows(ids: rows.map(\.path), at: shown?.path) { id in moving { store.page = id; to.scrollTo(id) } })
                    .onAppear { if let p = store.page { to.scrollTo(p, anchor: .center) } }
                }
            }
            .padding(.leading, 14).frame(minWidth: 264, idealWidth: 320, maxWidth: 320)
            ZStack { if let p = shown { PageView(site: site, page: p).id(p.path).transition(.melt) } }.frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

struct PageView: View {
    var site: Website; var page: Report.Page
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                HStack(alignment: .top, spacing: 16) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(page.path == "/" ? "Home page" : page.path).heading(32, 500).textSelection(.enabled).lineLimit(2).truncationMode(.middle)
                        Text(page.toFix == 0 ? "Nothing to fix" : "\(page.toFix) to fix").foregroundStyle(Color.dim).monospacedDigit()
                    }
                    Spacer(minLength: 0)
                    Button("Open") { visit(page.url) }.buttonStyle(QuietButton()).help("Open this page in your browser")
                }
                if !page.problems.isEmpty {
                    VStack(spacing: 0) {
                        ForEach(Array(page.problems.enumerated()), id: \.offset) { n, x in
                            HStack(alignment: .firstTextBaseline, spacing: 10) {
                                Mark(severity: x.severity, size: 12)
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(x.label).fontWeight(.medium)
                                    Text("\(x.found). \(x.fix)").foregroundStyle(Color.dim).lineSpacing(2).textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
                                }
                                Spacer(minLength: 0)
                            }
                            .padding(.horizontal, 14).padding(.vertical, 12)
                            if n < page.problems.count - 1 { Color.hairline.frame(height: 1).padding(.leading, 42) }
                        }
                    }
                    .card()
                }
                part("On Google") { GoogleResult(site: site, page: page).padding(16).frame(maxWidth: .infinity, alignment: .leading).card() }
                part("When someone shares it") { SharePicture(page: page).card() }
                part("What most AI assistants read") { Read(page: page).padding(16).frame(maxWidth: .infinity, alignment: .leading).card() }
            }
            .frame(maxWidth: 520, alignment: .leading).padding(.horizontal, 28).padding(.top, 10).padding(.bottom, 104).frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollIndicators(.never).fades(top: 10, bottom: 84)
    }
    private func part<C: View>(_ name: String, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 10) { Head(name); content() }
    }
}
