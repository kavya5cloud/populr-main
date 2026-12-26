#if SNAP
import SwiftUI

// Only in test builds: saves a picture of the window, then quits.
//   POPULR_SNAP_TO=out.png POPULR_SNAP_ADD=example.com POPULR_SNAP_LOOK=dark POPULR_SNAP_TAB=pages
@MainActor
enum Snap {
    static let env = ProcessInfo.processInfo.environment
    static func run(_ store: Store) async {
        guard let out = env["POPULR_SNAP_TO"] else { return }
        // Behind everything and out of the Dock, so it never takes the keyboard from anyone.
        NSApp.setActivationPolicy(.accessory)
        NSApp.windows.forEach { $0.orderBack(nil) }
        NSApp.hide(nil); NSApp.unhideWithoutActivation()
        if env["POPULR_SNAP_LOOK"] == "dark" { NSApp.appearance = NSAppearance(named: .darkAqua) } else { NSApp.appearance = NSAppearance(named: .aqua) }
        if let add = env["POPULR_SNAP_ADD"] { if let wrong = await store.add(add) { print("add said:", wrong) } }
        let from = Date()
        repeat { try? await Task.sleep(for: .milliseconds(300)) } while !store.progress.isEmpty && Date().timeIntervalSince(from) < 80
        if env["POPULR_SNAP_TAB"] == "add" { store.selected = nil }
        try? await Task.sleep(for: .seconds(Double(env["POPULR_SNAP_WAIT"] ?? "2.5")!))
        if let s = store.current { print(s.host, status(s, nil), s.report.map { "\($0.passed)/\($0.run) on \($0.pages.count)" } ?? "no report", s.problem ?? "", String(format: "%.1fs", Date().timeIntervalSince(from))) }
        try? await Task.sleep(for: .milliseconds(500))
        // An app may photograph its own window without asking for anything.
        typealias Take = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
        if let w = NSApp.windows.first(where: { $0.title != "" && $0.isVisible && $0.styleMask.contains(.titled) }), let f = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGWindowListCreateImage"),
           let image = unsafeBitCast(f, to: Take.self)(.null, 8, UInt32(w.windowNumber), 1)?.takeRetainedValue() {
            try? NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: out))
        } else { print("no window") }
        NSApp.terminate(nil)
    }
}
#endif
