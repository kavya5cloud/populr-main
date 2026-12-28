import SwiftUI

// How a page looks to the three who read it.

struct GoogleResult: View {
    var site: Website; var page: Report.Page
    private var trail: String {
        guard let u = URL(string: page.url), let h = u.host else { return page.url }
        return ([h + (u.port.map { ":\($0)" } ?? "")] + u.pathComponents.filter { $0 != "/" }).joined(separator: " › ")
    }
    var body: some View {
        if let h = page.hidden { Text(h).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true) } else {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 10) {
                    SiteIcon(site: site, size: 26)
                    VStack(alignment: .leading, spacing: 0) { Text(page.name).font(.custom("Arial", size: 13)).foregroundStyle(Color(hex: 0xe8eaed)); Text(trail).font(.custom("Arial", size: 11)).foregroundStyle(Color(hex: 0xd5d9dd)) }.lineLimit(1).truncationMode(.middle)
                }
                Text(page.googleTitle).font(.custom("Arial", size: 18)).foregroundStyle(Color(hex: 0xb5d4ff)).fixedSize(horizontal: false, vertical: true)
                Text(page.googleText.isEmpty ? "Google will pick some text from the page." : page.googleText).font(.custom("Arial", size: 13)).lineSpacing(3).foregroundStyle(Color(hex: 0xd5d9dd)).lineLimit(4).fixedSize(horizontal: false, vertical: true)
                if page.borrowed && !page.googleText.isEmpty { Text("There's no description, so this is the first text on the page. Google picks its own.").font(.system(size: 11)).foregroundStyle(Color.faint).fixedSize(horizontal: false, vertical: true) }
            }
        }
    }
}

struct SharePicture: View {
    var page: Report.Page; var words = 2
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Color.black.opacity(0.18).aspectRatio(1.91, contentMode: .fit).overlay {
                if let i = page.image, let u = URL(string: i) {
                    AsyncImage(url: u) { state in
                        if let image = state.image { image.resizable().scaledToFill() } else if state.error != nil { none("The picture didn't load") } else { ProgressView().controlSize(.small) }
                    }
                } else { none("No picture") }
            }
            .clipped()
            VStack(alignment: .leading, spacing: 3) {
                Text(page.shareTitle).fontWeight(.semibold).foregroundStyle(Color.ink).lineLimit(2)
                if !page.shareText.isEmpty { Text(page.shareText).font(.system(size: 12)).foregroundStyle(Color.dim).lineLimit(words) }
            }
            .fixedSize(horizontal: false, vertical: true).padding(.horizontal, 16).padding(.vertical, 13)
        }
    }
    private func none(_ text: String) -> some View { VStack(spacing: 6) { Image(systemName: "photo").font(.system(size: 20, weight: .light)); Text(text).font(.system(size: 12)) }.foregroundStyle(Color.dim) }
}

/// Plain text, because that's all most assistants get.
struct Read: View {
    var page: Report.Page; var lines: Int?
    var body: some View {
        Text(page.reads.isEmpty ? "Almost nothing. This page is drawn by JavaScript, and most AI assistants don't run it." : page.reads + "…")
            .font(.system(size: 11.5, design: page.reads.isEmpty ? .default : .monospaced)).lineSpacing(4).foregroundStyle(Color.dim).lineLimit(lines).textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
    }
}
