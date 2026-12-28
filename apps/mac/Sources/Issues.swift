import SwiftUI

/// Every problem on the left, and what to do about the chosen one on the right.
struct Issues: View {
    @EnvironmentObject var store: Store
    var report: Report
    @Namespace private var space
    private var list: [Report.Group] { report.groups.filter { g in store.reader.map { (g.readers ?? []).contains($0) } ?? true } }
    private var shown: Report.Group? { list.first { $0.id == store.issue } ?? list.first }

    var body: some View {
        if report.groups.isEmpty { Nothing(title: "Nothing to fix", text: "Every check passes on every page Populr read.").padding(.bottom, 50) } else {
            HStack(spacing: 0) {
                VStack(spacing: 0) {
                    readers
                    if list.isEmpty { Nothing(title: "Nothing to fix here", text: "Choose All to see the rest.") } else {
                        ScrollViewReader { to in
                            ScrollView {
                                VStack(alignment: .leading, spacing: 18) {
                                    ForEach(Severity.allCases, id: \.self) { s in
                                        let some = list.filter { $0.severity == s }
                                        if !some.isEmpty {
                                            VStack(alignment: .leading, spacing: 6) {
                                                Text(s.plural).font(.system(size: 12, weight: .medium)).foregroundStyle(Color.dim).padding(.leading, 12).accessibilityAddTraits(.isHeader)
                                                Rows(items: some, id: \.id, chosen: shown?.id, line: nil, press: { g in moving { store.issue = g.id } }) { row($0) }
                                            }
                                        }
                                    }
                                }
                                .padding(.top, 14).padding(.bottom, 90)
                            }
                            .scrollIndicators(.never).fades(top: 12, bottom: 76)
                            .modifier(Arrows(ids: Severity.allCases.flatMap { s in list.filter { $0.severity == s }.map(\.id) }, at: shown?.id) { id in moving { store.issue = id; to.scrollTo(id) } })
                        }
                    }
                }
                .padding(.leading, 14).frame(minWidth: 250, idealWidth: 296, maxWidth: 296)
                ZStack { if let g = shown { Detail(group: g).id(g.id).transition(.melt) } }.frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
    }

    // Whose problems to show. The light behind the chosen one slides across.
    private var readers: some View {
        HStack(spacing: 2) {
            ForEach(whose, id: \.self) { r in
                choice(r)
            }
        }
        .padding(3).background(.white.opacity(0.09), in: Capsule()).overlay(Capsule().strokeBorder(Color.hairline, lineWidth: 1))
    }

    private let whose: [Reader?] = [nil, .google, .share, .ai]
    private func hint(_ r: Reader?) -> String { switch r { case nil: "Everything"; case .google: "Only what affects Google"; case .share: "Only what affects shared links"; case .ai: "Only what affects AI assistants" } }
    private func choice(_ r: Reader?) -> some View {
        let on = store.reader == r
        return Button { moving { store.reader = r } } label: {
            Text(r?.short ?? "All").font(.system(size: 12, weight: on ? .semibold : .medium)).foregroundStyle(on ? Color.night : Color.dim)
                .frame(maxWidth: .infinity).frame(height: 28)
                .background { if on { Capsule().fill(.white.opacity(0.93)).matchedGeometryEffect(id: "on", in: space) } }.contentShape(Capsule())
        }
        .buttonStyle(.plain).help(hint(r)).accessibilityLabel(r?.name ?? "All").accessibilityAddTraits(on ? .isSelected : [])
    }

    private func row(_ g: Report.Group) -> some View {
        HStack(spacing: 9) {
            Mark(severity: g.severity, size: 12)
            VStack(alignment: .leading, spacing: 1) {
                Text(g.label).fontWeight(.medium).lineLimit(1)
                Text(g.place).font(.system(size: 11)).foregroundStyle(Color.dim).lineLimit(1).truncationMode(.middle).monospacedDigit()
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 8)
    }

    struct Detail: View {
        @EnvironmentObject var store: Store
        var group: Report.Group
        @State private var width: CGFloat = 560
        private var hurts: String { (group.readers ?? []).map { $0 == .google ? "Google" : $0 == .ai ? "AI assistants" : "shared links" }.formatted(.list(type: .and)) }
        var body: some View {
            ScrollView {
                VStack(alignment: .leading, spacing: 28) {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack(alignment: .firstTextBaseline, spacing: 6) { Mark(severity: group.severity, size: 12); Text(group.severity.name).foregroundStyle(group.severity.color).fontWeight(.semibold); if !hurts.isEmpty { Text("Affects \(hurts)").foregroundStyle(Color.dim).padding(.leading, 6) } }.font(.system(size: 12))
                        Text(group.label).heading(40, 500).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                    }
                    part("Why it matters", group.why)
                    VStack(alignment: .leading, spacing: 16) {
                        part("How to fix it", group.fix)
                        Button("Copy fix for AI") { store.copy(group.prompt, pasted) }.buttonStyle(InkButton(large: true)).help("Copy instructions an AI can follow to fix this")
                    }
                    VStack(alignment: .leading, spacing: 12) {
                        Head(group.items.count == 1 ? "Where it is" : "Where it is, \(group.items.count) places")
                        VStack(spacing: 0) {
                            ForEach(Array(group.items.enumerated()), id: \.offset) { n, i in
                                let row = width < 520 ? AnyLayout(VStackLayout(alignment: .leading, spacing: 3)) : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 16))
                                row {
                                    if let p = i.path { Button { moving { store.show(page: p) } } label: { Text(p).fontWeight(.medium).lineLimit(1).truncationMode(.middle) }.buttonStyle(WordButton()).frame(width: 140, alignment: .leading).help("See \(p)") }
                                    else { Text("Whole site").fontWeight(.medium).frame(width: 140, alignment: .leading) }
                                    Text(i.found).foregroundStyle(Color.dim).textSelection(.enabled).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)
                                }
                                .padding(.horizontal, 16).padding(.vertical, 12)
                                if n < group.items.count - 1 { Color.hairline.frame(height: 1).padding(.leading, 16) }
                            }
                        }
                        .card()
                    }
                }
                .frame(maxWidth: 640, alignment: .leading).padding(.horizontal, 32).padding(.top, 10).padding(.bottom, 104).frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollIndicators(.never).fades(top: 10, bottom: 84)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        }
        private func part(_ title: String, _ text: String) -> some View {
            VStack(alignment: .leading, spacing: 6) { Head(title); Text(text).font(.system(size: 14)).lineSpacing(4).foregroundStyle(Color.dim).textSelection(.enabled).fixedSize(horizontal: false, vertical: true) }
        }
    }
}
