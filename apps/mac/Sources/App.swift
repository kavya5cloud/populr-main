import SwiftUI

@main
struct PopulrApp: App {
    @NSApplicationDelegateAdaptor(Delegate.self) private var delegate
    @StateObject private var store = Store()

    var body: some Scene {
        Window("Populr SEO", id: "main") {
            Main().environmentObject(store).frame(minWidth: 820, minHeight: 540).tint(Color.leaf)
        }
        .defaultSize(width: 1080, height: 720)
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("Add a website…") { store.selected = nil }.keyboardShortcut("n")
            }
            CommandGroup(after: .newItem) {
                Button("Check again") { if let s = store.current { store.check(s.id) } }.keyboardShortcut("r").disabled(store.current == nil)
                Button("Check every website") { store.checkAll() }.keyboardShortcut("r", modifiers: [.command, .shift]).disabled(store.sites.isEmpty)
            }
            CommandGroup(replacing: .help) {
                Button("Populr SEO help") { NSWorkspace.shared.open(URL(string: "https://www.trypopulr.in/developers/docs")!) }
            }
        }
        MenuBarExtra {
            Tray().environmentObject(store)
        } label: {
            Image(nsImage: Plane.menu)
            if store.toFix > 0 { Text("\(store.toFix)") }
        }
        Settings { Preferences().environmentObject(store).tint(Color.leaf) }
    }
}

final class Delegate: NSObject, NSApplicationDelegate {
    // Closing the window leaves it in the menu bar, where the daily check runs from.
    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { false }
}

struct Tray: View {
    @EnvironmentObject var store: Store
    @Environment(\.openWindow) private var openWindow

    private func show(_ id: Website.ID?) { store.selected = id; openWindow(id: "main"); NSApp.activate(ignoringOtherApps: true) }
    var body: some View {
        if store.sites.isEmpty { Text("No websites yet") }
        ForEach(store.sites) { s in
            Button("\(s.host): \(status(s, store.progress[s.id]).lowercasedFirst)") { show(s.id) }
        }
        Divider()
        Button("Check every website") { store.checkAll() }.disabled(store.sites.isEmpty)
        Button("Add a website…") { show(nil) }
        Button("Open Populr SEO") { show(store.selected) }
        Divider()
        Button("Quit") { NSApp.terminate(nil) }.keyboardShortcut("q")
    }
}

struct Preferences: View {
    @EnvironmentObject var store: Store
    var body: some View {
        Form {
            Toggle("Open when I log in", isOn: Binding(get: { store.opensAtLogin }, set: { store.opensAtLogin = $0 }))
            Text("Websites set to “Check every day” are checked while Populr SEO is open, including when only its menu bar icon is showing.")
                .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            Divider()
            Text("Websites are read from this Mac. What's found stays on it: nothing is sent to Populr.")
                .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .padding(24).frame(width: 420)
    }
}

func status(_ s: Website, _ progress: String?) -> String {
    if let progress { return progress }
    if s.problem != nil { return "Couldn't be read" }
    guard let r = s.report else { return "Not checked yet" }
    return r.toFix == 0 ? "Nothing to fix" : "\(r.toFix) to fix"
}

extension String {
    var lowercasedFirst: String { prefix(1).lowercased() + dropFirst() }
}
extension Color {
    static let leaf = Color(nsColor: NSColor(name: nil) { a in
        a.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? NSColor(red: 0.27, green: 0.55, blue: 0.40, alpha: 1) : NSColor(red: 0.184, green: 0.416, blue: 0.298, alpha: 1)
    })
    static let sheet = Color(nsColor: .controlBackgroundColor)
    static let hairline = Color(nsColor: .separatorColor)
}

/// Populr's paper plane, drawn from the same points as the logo.
enum Plane {
    static func path(in box: CGRect) -> CGPath {
        let at = { (x: CGFloat, y: CGFloat) in CGPoint(x: box.minX + x / 24 * box.width, y: box.maxY - y / 24 * box.height) }
        let p = CGMutablePath()
        p.move(to: at(3.6, 10.1)); p.addLine(to: at(20.4, 3.4)); p.addLine(to: at(13.3, 20.2)); p.addLine(to: at(11.4, 12.6)); p.closeSubpath()
        return p
    }
    static let menu: NSImage = {
        let i = NSImage(size: NSSize(width: 18, height: 18), flipped: false) { r in
            guard let c = NSGraphicsContext.current?.cgContext else { return false }
            c.setLineJoin(.round); c.setLineWidth(1.2); c.addPath(path(in: r)); c.drawPath(using: .fillStroke)
            return true
        }
        i.isTemplate = true
        i.accessibilityDescription = "Populr SEO"
        return i
    }()
}
