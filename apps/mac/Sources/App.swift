import SwiftUI

@main
struct PopulrApp: App {
    @NSApplicationDelegateAdaptor(Delegate.self) private var delegate
    @StateObject private var store = Store()
    #if SNAP
    init() { Snap.pretendActive() }
    #endif

    var body: some Scene {
        Window("Populr SEO", id: "main") {
            Main().environmentObject(store).frame(minWidth: 900, minHeight: 600).tint(Color.on)
        }
        .windowStyle(.hiddenTitleBar).defaultSize(width: 1240, height: 820)
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("Add a website…") { store.selected = nil }.keyboardShortcut("n")
            }
            CommandGroup(after: .newItem) {
                Button("Check again") { if let s = store.current { store.check(s.id) } }.keyboardShortcut("r").disabled(store.current == nil)
                Button("Check every website") { store.checkAll() }.keyboardShortcut("r", modifiers: [.command, .shift]).disabled(store.sites.isEmpty)
            }
            CommandGroup(replacing: .textEditing) {
                Button("Find anything") { store.asked += 1 }.keyboardShortcut("k").disabled(store.current?.report == nil)
            }
            CommandGroup(before: .sidebar) {
                ForEach(Array(Tab.allCases.enumerated()), id: \.offset) { n, t in
                    Button(t.rawValue) { moving { store.tab = t } }.keyboardShortcut(KeyEquivalent(Character("\(n + 1)"))).disabled(store.current?.report == nil)
                }
                Divider()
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
        Settings { Preferences().environmentObject(store).tint(Color.on) }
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
    private let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
    var body: some View {
        Form {
            Section {
                Toggle(isOn: Binding(get: { store.opensAtLogin }, set: { store.opensAtLogin = $0 })) {
                    Text("Open when I log in")
                    Text("Daily checks run while Populr SEO is open, even when only its menu bar icon is showing.")
                }
            }
            Section {
                LabeledContent { } label: {
                    Text("Your websites stay on this Mac")
                    Text("Pages are read from here, and what's found is kept here. Nothing is sent to Populr.")
                }
            }
            Section { LabeledContent("Version", value: version) }
        }
        .formStyle(.grouped).frame(width: 460).fixedSize(horizontal: false, vertical: true)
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
