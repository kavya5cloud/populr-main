#if SNAP
import Combine
import SwiftUI

// Only in test builds: saves pictures of the window, then quits.
//   POPULR_SNAP_TO=folder POPULR_SNAP_ADD=example.com POPULR_SNAP_SHOTS=overview,issues,pages,add,reading,settings
//   POPULR_SNAP_LOOKS=light,dark POPULR_SNAP_SIZE=1180x800
// Shots can also act: click:340x460, key:125 (down arrow), scroll:700, toast, wait:9, and those listed further down.
@MainActor
enum Snap {
    static let typed = PassthroughSubject<String, Never>(), pointed = PassthroughSubject<CGFloat?, Never>()
    static let env = ProcessInfo.processInfo.environment
    /// Draws the window as if it were in front, without it ever being in front.
    static func pretendActive() {
        guard let yes = class_getInstanceMethod(NSWindow.self, #selector(NSWindow.snapYes)) else { return }
        for n in ["isKeyWindow", "isMainWindow", "_hasActiveAppearance", "hasKeyAppearance", "_hasKeyAppearance", "hasMainAppearance", "_hasMainAppearance", "_hasActiveControls"] {
            if let m = class_getInstanceMethod(NSWindow.self, Selector((n))) { method_setImplementation(m, method_getImplementation(yes)) }
        }
    }
    static func run(_ store: Store) async {
        setlinebuf(stdout)
        guard let out = env["POPULR_SNAP_TO"] else { return }
        // Behind everything and out of the Dock, so it never takes the keyboard from anyone.
        NSApp.setActivationPolicy(.accessory)
        NSApp.windows.forEach { $0.orderBack(nil) }
        NSApp.hide(nil); NSApp.unhideWithoutActivation()
        if let add = env["POPULR_SNAP_ADD"] { if let wrong = await store.add(add) { print("add said:", wrong) } }
        let from = Date()
        repeat { try? await Task.sleep(for: .milliseconds(300)) } while !store.progress.isEmpty && Date().timeIntervalSince(from) < 60
        if let s = store.current { print(s.host, status(s, nil), s.report.map { "\($0.passed)/\($0.run) on \($0.pages.count)" } ?? "no report", s.problem ?? "", String(format: "%.1fs", Date().timeIntervalSince(from))) }
        let site = store.selected
        let window = NSApp.windows.first { $0.isVisible && $0.styleMask.contains(.titled) }
        if let s = env["POPULR_SNAP_SIZE"]?.split(separator: "x").compactMap({ Double($0) }), s.count == 2 { window?.setContentSize(NSSize(width: s[0], height: s[1])) }
        for shot in (env["POPULR_SNAP_SHOTS"] ?? "overview").split(separator: ",").map(String.init) {
            store.selected = shot == "add" ? nil : site
            if let t = Tab.allCases.first(where: { $0.rawValue.lowercased() == shot }) { store.tab = t }
            if shot == "reading", let site { store.pretend(site, "13 of 34 pages") }
            var w = window
            if shot == "settings" { w = NSWindow(contentViewController: NSHostingController(rootView: Preferences().environmentObject(store).tint(Color.on))); w?.title = "Settings"; w?.orderBack(nil) }
            // "click:340x460" clicks there, counted from the top left. It goes straight to this window, not through the mouse.
            if shot.hasPrefix("click:"), let w {
                let at = shot.dropFirst(6).split(separator: "x").compactMap { Double($0) }, was = store.tab
                func event(_ type: NSEvent.EventType) -> NSEvent? { NSEvent.mouseEvent(with: type, location: NSPoint(x: at[0], y: w.frame.height - at[1]), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: w.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1) }
                // The release waits in line first, because lists hold on until they see it.
                if let up = event(.leftMouseUp), let down = event(.leftMouseDown) { NSApp.postEvent(up, atStart: false); w.sendEvent(down) }
                try? await Task.sleep(for: .seconds(0.3)); print("click", at, was.rawValue, "->", store.tab.rawValue, store.said ?? "")
            }
            // "type:pricing" fills the bar at the bottom, "point:420" puts the pointer over the bars, "issue:2" and "page:/pricing" open one.
            if shot.hasPrefix("type:") { typed.send(String(shot.dropFirst(5))) } else { typed.send("") }
            pointed.send(shot.hasPrefix("point:") ? Double(shot.dropFirst(6)).map { CGFloat($0) } : nil)
            if shot.hasPrefix("issue:"), let n = Int(shot.dropFirst(6)), let g = store.current?.report?.groups { moving { store.show(issue: g[min(n, g.count - 1)].id) } }
            if shot.hasPrefix("page:") { moving { store.show(page: String(shot.dropFirst(5))) } }
            // "key:125" presses the down arrow.
            if shot.hasPrefix("key:"), let w, let code = UInt16(shot.dropFirst(4)) {
                let arrow = String(UnicodeScalar(code == 125 ? NSDownArrowFunctionKey : NSUpArrowFunctionKey)!)
                if let e = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [.function, .numericPad], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: w.windowNumber, context: nil, characters: arrow, charactersIgnoringModifiers: arrow, isARepeat: false, keyCode: code) { w.sendEvent(e) }
            }
            if shot == "toast" { store.said = pasted }
            // "wait:9" leaves the window alone for that long, to measure what it costs to have open.
            if shot.hasPrefix("wait:"), let n = Double(shot.dropFirst(5)) { try? await Task.sleep(for: .seconds(n)) }
            // "scroll:700" moves the biggest scrolling area down that far.
            if shot.hasPrefix("scroll:"), let y = Double(shot.dropFirst(7)), let c = w?.contentView {
                var areas: [NSScrollView] = []
                func find(_ v: NSView) { if let a = v as? NSScrollView { areas.append(a) }; v.subviews.forEach(find) }
                find(c)
                if let a = areas.max(by: { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }) { a.contentView.scroll(to: NSPoint(x: 0, y: y)); a.reflectScrolledClipView(a.contentView) }
            }
            for look in (env["POPULR_SNAP_LOOKS"] ?? "light").split(separator: ",").map(String.init) {
                NSApp.appearance = NSAppearance(named: look == "dark" ? .darkAqua : .aqua)
                try? await Task.sleep(for: .seconds(0.9))
                if let w { take(w, "\(out)-\(shot.replacingOccurrences(of: ":", with: "-").replacingOccurrences(of: "/", with: "_"))-\(look).png") } else { print("no window") }
            }
        }
        NSApp.terminate(nil)
    }
    // An app may photograph its own window without asking for anything.
    private static func take(_ w: NSWindow, _ file: String) {
        typealias Take = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
        guard let f = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGWindowListCreateImage"), let image = unsafeBitCast(f, to: Take.self)(.null, 8, UInt32(w.windowNumber), 1)?.takeRetainedValue() else { return print("no picture") }
        try? NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: file))
    }
}
extension NSWindow { @objc func snapYes() -> Bool { true } }
#endif
