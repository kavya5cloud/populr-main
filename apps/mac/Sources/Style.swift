import CoreText
import SwiftUI

// Populr's look on the Mac: white words on glass, over moving light. See Flow.swift for the light.

extension Color {
    init(hex h: UInt32, _ o: Double = 1) { self.init(.sRGB, red: Double(h >> 16 & 255) / 255, green: Double(h >> 8 & 255) / 255, blue: Double(h & 255) / 255, opacity: o) }
    static let ink = Color.white
    static let dim = Color.white.opacity(0.82)
    static let faint = Color.white.opacity(0.68)
    static let hairline = Color.white.opacity(0.13)
    static let edge = Color.white.opacity(0.28)
    static let well = Color.white.opacity(0.10)
    static let night = Color(hex: 0x0c211a)
    static let leaf = Color(hex: 0xbdf3d5)
    static let on = Color(hex: 0x4cc48c)
    static let alarm = Color(hex: 0xffb3a3)
    static let amber = Color(hex: 0xffdb99)
    static let slate = Color(hex: 0xcfe0f7)
}

extension Severity {
    var name: String { switch self { case .error: "Fix first"; case .warning: "Worth fixing"; case .tip: "Small improvement" } }
    var plural: String { self == .tip ? "Small improvements" : name }
    var color: Color { switch self { case .error: .alarm; case .warning: .amber; case .tip: .slate } }
    /// A bar's color, from its top to its foot.
    var bar: [Color] { switch self { case .error: [Color(hex: 0xffb7a4), Color(hex: 0xf0603f)]; case .warning: [Color(hex: 0xffe6ae), Color(hex: 0xe8a63c)]; case .tip: Severity.clean } }
    static let clean = [Color.white.opacity(0.62), Color.white.opacity(0.26)]
    var symbol: String { switch self { case .error: "exclamationmark.octagon.fill"; case .warning: "exclamationmark.triangle.fill"; case .tip: "lightbulb.fill" } }
}

/// Host Grotesk, for headings. Anything it has no letters for falls back to the system's font.
enum Face {
    private static let base: CTFontDescriptor? = Bundle.main.url(forResource: "HostGrotesk", withExtension: "ttf")
        .flatMap { CTFontManagerCreateFontDescriptorsFromURL($0 as CFURL) as? [CTFontDescriptor] }?.first
    static func font(_ size: CGFloat, _ weight: CGFloat) -> Font {
        guard let base else { return .system(size: size, weight: .semibold) }
        let wght = 0x77676874 as CFNumber // "wght"
        return Font(CTFontCreateWithFontDescriptor(CTFontDescriptorCreateCopyWithVariation(base, wght, weight), size, nil))
    }
}
extension Text {
    func heading(_ size: CGFloat, _ weight: CGFloat = 560) -> Text { font(Face.font(size, weight)).tracking(size > 22 ? -0.018 * size : -0.006 * size) }
}

// ── How things move ──

#if SNAP
let hovers = false // In a test picture nothing lights up because the real pointer happens to be there.
#else
let hovers = true
#endif

extension Animation {
    static let flow = Animation.spring(response: 0.46, dampingFraction: 0.82)
    static let glide = Animation.spring(response: 0.28, dampingFraction: 0.86)
}
/// Moves with `a`, or changes at once for people who asked their Mac for less motion.
@MainActor func moving(_ a: Animation = .flow, _ change: () -> Void) {
    if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion { change() } else { withAnimation(a, change) }
}
extension AnyTransition {
    @MainActor static var melt: AnyTransition { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? .opacity : .modifier(active: Melt(away: true), identity: Melt(away: false)) }
}
private struct Melt: ViewModifier {
    var away: Bool
    func body(content: Content) -> some View { content.blur(radius: away ? 14 : 0).opacity(away ? 0 : 1).scaleEffect(away ? 0.985 : 1).offset(y: away ? 10 : 0) }
}

// ── Glass ──

private struct Rim<S: InsettableShape>: View {
    var shape: S; var strength: Double
    var body: some View { shape.strokeBorder(LinearGradient(colors: [.white.opacity(0.46 * strength), .white.opacity(0.10 * strength), .white.opacity(0.24 * strength)], startPoint: .topLeading, endPoint: .bottomTrailing), lineWidth: 1) }
}
/// The big pane everything sits on. Dark enough that white words can always be read on it.
private struct Pane: ViewModifier {
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.accessibilityReduceTransparency) private var solid
    var radius: CGFloat
    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        content.background(Color(hex: 0x04100d, contrast == .increased || solid ? 0.74 : 0.38), in: shape).clipShape(shape).overlay(Rim(shape: shape, strength: 0.9).allowsHitTesting(false)).shadow(color: .black.opacity(0.18), radius: 24, y: 10)
    }
}
extension View {
    func pane(_ radius: CGFloat = 20) -> some View { modifier(Pane(radius: radius)) }
    func card(_ radius: CGFloat = 16, lit: Bool = false) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        return background(.white.opacity(lit ? 0.115 : 0.075), in: shape).clipShape(shape).overlay(Rim(shape: shape, strength: lit ? 0.85 : 0.5).allowsHitTesting(false))
    }
    /// Glass that bends what's behind it, on Macs that can draw it.
    @ViewBuilder func glass<S: InsettableShape>(_ shape: S, dark: Double = 0) -> some View {
        if #available(macOS 26, *) { background(Color(hex: 0x04130e, dark), in: shape).glassEffect(.regular, in: shape) }
        else { background(Color(hex: 0x04130e, dark), in: shape).background(.ultraThinMaterial, in: shape).overlay(Rim(shape: shape, strength: 0.7).allowsHitTesting(false)) }
    }
    /// Lets what scrolls dissolve at the ends instead of being cut.
    func fades(top: CGFloat = 0, bottom: CGFloat = 0) -> some View {
        mask { VStack(spacing: 0) { LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom).frame(height: top); Color.black; LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom).frame(height: bottom) } }
    }
}

// ── Buttons ──

/// The one thing to do on a screen.
struct InkButton: ButtonStyle {
    var large = false
    func makeBody(configuration c: Configuration) -> some View { Face(c: c, large: large) }
    private struct Face: View {
        var c: Configuration; var large: Bool
        @Environment(\.isEnabled) private var enabled
        @State private var over = false
        var body: some View {
            c.label.font(.system(size: large ? 14 : 13, weight: .semibold)).foregroundStyle(Color.night).lineLimit(1).fixedSize()
                .padding(.horizontal, large ? 20 : 15).frame(height: large ? 38 : 32)
                .background(.white.opacity(!enabled ? 0.5 : over ? 1 : 0.92), in: Capsule()).shadow(color: .white.opacity(over && enabled ? 0.35 : 0), radius: 14)
                .scaleEffect(c.isPressed ? 0.95 : 1).contentShape(Capsule()).onHover { over = $0 }
                .animation(.glide, value: over).animation(.glide, value: c.isPressed)
        }
    }
}
struct QuietButton: ButtonStyle {
    func makeBody(configuration c: Configuration) -> some View { Face(c: c) }
    private struct Face: View {
        var c: Configuration
        @State private var over = false
        var body: some View {
            c.label.font(.system(size: 13, weight: .medium)).foregroundStyle(Color.ink).lineLimit(1).fixedSize()
                .padding(.horizontal, 15).frame(height: 32).background(.white.opacity(over ? 0.2 : 0.11), in: Capsule()).overlay(Capsule().strokeBorder(Color.edge, lineWidth: 1))
                .scaleEffect(c.isPressed ? 0.95 : 1).contentShape(Capsule()).onHover { over = $0 }
                .animation(.glide, value: over).animation(.glide, value: c.isPressed)
        }
    }
}
/// A picture in a circle.
struct RoundButton: ButtonStyle {
    var size: CGFloat = 32
    func makeBody(configuration c: Configuration) -> some View { Face(c: c, size: size) }
    private struct Face: View {
        var c: Configuration; var size: CGFloat
        @Environment(\.isEnabled) private var enabled
        @State private var over = false
        var body: some View {
            c.label.labelStyle(.iconOnly).font(.system(size: size * 0.44, weight: .medium)).foregroundStyle(Color.ink.opacity(enabled ? 1 : 0.5)).frame(width: size, height: size)
                .background(.white.opacity(over ? 0.2 : 0), in: Circle()).scaleEffect(c.isPressed ? 0.9 : 1).contentShape(Circle()).onHover { over = $0 }
                .animation(.glide, value: over).animation(.glide, value: c.isPressed)
        }
    }
}
/// Anything that gives a little when it's pressed.
struct Press: ButtonStyle {
    func makeBody(configuration c: Configuration) -> some View { c.label.contentShape(Rectangle()).scaleEffect(c.isPressed ? 0.985 : 1).opacity(c.isPressed ? 0.8 : 1).animation(.glide, value: c.isPressed) }
}
struct WordButton: ButtonStyle {
    var color = Color.leaf
    func makeBody(configuration c: Configuration) -> some View { Face(c: c, color: color) }
    private struct Face: View {
        var c: Configuration
        @State private var over = false
        var color: Color
        var body: some View { c.label.foregroundStyle(over ? .white : color).opacity(c.isPressed ? 0.6 : 1).contentShape(Rectangle()).onHover { over = $0 }.animation(.glide, value: over) }
    }
}

/// Rows with one highlight, which slides to the row under the pointer instead of blinking on and off.
struct Rows<Item, ID: Hashable, Label: View>: View {
    var items: [Item]; var id: KeyPath<Item, ID>; var chosen: ID?; var line: CGFloat?; var radius: CGFloat = 12
    var press: (Item) -> Void
    @ViewBuilder var label: (Item) -> Label
    @Namespace private var space
    @State private var over: ID?
    var body: some View {
        VStack(spacing: line == nil ? 2 : 0) {
            ForEach(items, id: id) { i in
                let me = i[keyPath: id], shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
                Button { press(i) } label: { label(i).frame(maxWidth: .infinity, alignment: .leading) }.buttonStyle(Press())
                    .background { ZStack {
                        if chosen == me { shape.fill(.white.opacity(0.14)).overlay(Rim(shape: shape, strength: 0.7)).matchedGeometryEffect(id: "chosen", in: space) }
                        if over == me && chosen != me { shape.fill(.white.opacity(0.09)).matchedGeometryEffect(id: "over", in: space) }
                    }.padding(line == nil ? 0 : 4) }
                    .onHover { if $0 && hovers { moving(.glide) { over = me } } }
                    .accessibilityAddTraits(chosen == me ? .isSelected : []).id(me)
                if let line, me != items.last?[keyPath: id] { Color.hairline.frame(height: 1).padding(.leading, line) }
            }
        }
        .onHover { if !$0 { moving(.glide) { over = nil } } }
        .animation(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? nil : .glide, value: chosen)
    }
}
/// Up and down move through a list once it has been clicked, or reached with Tab.
struct Arrows<ID: Hashable>: ViewModifier {
    var ids: [ID]; var at: ID?; var go: (ID) -> Void
    @FocusState private var here: Bool
    func body(content: Content) -> some View {
        content.focusable().focused($here).focusEffectDisabled().simultaneousGesture(TapGesture().onEnded { here = true })
            .onMoveCommand { d in
                guard d == .up || d == .down, !ids.isEmpty else { return }
                let i = at.flatMap { ids.firstIndex(of: $0) } ?? 0
                go(ids[min(max(i + (d == .down ? 1 : -1), 0), ids.count - 1)])
            }
    }
}

// ── Populr's mark and its light ──

/// Populr's paper plane, drawn from the same points as the logo.
enum Plane {
    static func path(in box: CGRect) -> CGPath {
        let at = { (x: CGFloat, y: CGFloat) in CGPoint(x: box.minX + x / 24 * box.width, y: box.maxY - y / 24 * box.height) }
        let p = CGMutablePath()
        p.move(to: at(3.6, 10.1)); p.addLine(to: at(20.4, 3.4)); p.addLine(to: at(13.3, 20.2)); p.addLine(to: at(11.4, 12.6)); p.closeSubpath()
        return p
    }
    static func image(_ size: CGFloat) -> NSImage {
        let i = NSImage(size: NSSize(width: size, height: size), flipped: false) { r in
            guard let c = NSGraphicsContext.current?.cgContext else { return false }
            c.setLineJoin(.round); c.setLineWidth(size / 15); c.addPath(path(in: r)); c.drawPath(using: .fillStroke)
            return true
        }
        i.isTemplate = true
        i.accessibilityDescription = "Populr SEO"
        return i
    }
    static let menu = image(18)
}

/// Populr's plane. It glides while Populr is reading.
struct Logo: View {
    private struct Outline: Shape { func path(in r: CGRect) -> Path { Path(Plane.path(in: r)).applying(.init(translationX: 0, y: r.minY + r.maxY).scaledBy(x: 1, y: -1)) } }
    @Environment(\.accessibilityReduceMotion) private var still
    var size: CGFloat; var flying = false
    @State private var up = false
    var body: some View {
        ZStack { Outline().fill(.white); Outline().stroke(.white, style: .init(lineWidth: size / 15, lineJoin: .round)) }
            .frame(width: size, height: size).compositingGroup()
            .shadow(color: .black.opacity(size > 40 ? 0.22 : 0), radius: size / 9, y: flying && up ? size / 7 : size / 12)
            .rotationEffect(.degrees(flying ? (up ? -5 : 4) : 0)).offset(x: flying ? (up ? size * 0.03 : -size * 0.03) : 0, y: flying ? (up ? -size * 0.07 : size * 0.07) : 0)
            .animation(flying && !still ? .easeInOut(duration: 1.5).repeatForever(autoreverses: true) : nil, value: up)
            .onAppear { if flying && !still { up = true } }.accessibilityHidden(true)
    }
}

/// The green light behind Populr's pictures.
struct Light: View {
    private struct Beam { var angle: Double; var stops: [(UInt32, Double, Double)] }
    private let beams = [
        Beam(angle: 125, stops: [(0x0b2a1f, 1, 0), (0x1c4a39, 1, 0.38), (0x143a2c, 1, 0.62), (0x0c2b20, 1, 1)]),
        Beam(angle: 112, stops: [(0xa8ba8c, 0, 0.66), (0xa8ba8c, 0.34, 0.80), (0xa8ba8c, 0, 0.94)]),
        Beam(angle: 118, stops: [(0x78a88a, 0, 0.34), (0x78a88a, 0.42, 0.47), (0x78a88a, 0, 0.60)]),
    ]
    var body: some View {
        Canvas { c, size in
            for b in beams {
                // The same geometry CSS uses for an angle.
                let a = b.angle * .pi / 180, x = sin(a), y = -cos(a), half = (abs(size.width * x) + abs(size.height * y)) / 2
                let mid = CGPoint(x: size.width / 2, y: size.height / 2)
                let g = Gradient(stops: b.stops.map { h, o, at in .init(color: Color(.sRGB, red: Double(h >> 16 & 255) / 255, green: Double(h >> 8 & 255) / 255, blue: Double(h & 255) / 255, opacity: o), location: at) })
                c.fill(Path(CGRect(origin: .zero, size: size)), with: .linearGradient(g, startPoint: CGPoint(x: mid.x - x * half, y: mid.y - y * half), endPoint: CGPoint(x: mid.x + x * half, y: mid.y + y * half)))
            }
        }
        .accessibilityHidden(true)
    }
}

// ── Small shared pieces ──

/// The site's own icon, or its first letter until there is one.
struct SiteIcon: View {
    @EnvironmentObject var store: Store
    var site: Website; var size: CGFloat
    var body: some View {
        Group {
            if let i = store.icons[site.id] { Image(nsImage: i.image).resizable().interpolation(.high).scaledToFit().padding(i.fills ? 0 : size * 0.14).background(i.fills ? Color.clear : .white) }
            else { Text(site.name.prefix(1).uppercased()).font(.system(size: size * 0.46, weight: .semibold)).foregroundStyle(Color.ink).frame(maxWidth: .infinity, maxHeight: .infinity).background(.white.opacity(0.18)) }
        }
        .frame(width: size, height: size).clipShape(RoundedRectangle(cornerRadius: size * 0.27, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: size * 0.27, style: .continuous).strokeBorder(.white.opacity(0.22), lineWidth: 1)).accessibilityHidden(true)
    }
}

struct Mark: View {
    var severity: Severity; var size: CGFloat = 13
    var body: some View { Image(systemName: severity.symbol).font(.system(size: size)).foregroundStyle(severity.color).frame(width: size + 5).accessibilityLabel(severity.name) }
}

/// A section's name, with something small on the right.
struct Head<Side: View>: View {
    var text: String; @ViewBuilder var side: () -> Side
    var body: some View {
        HStack(alignment: .firstTextBaseline) { Text(text).heading(16).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader); Spacer(minLength: 12); side() }
    }
}
extension Head where Side == EmptyView { init(_ text: String) { self.init(text: text) { EmptyView() } } }

struct Nothing: View {
    var title: String; var text: String
    var body: some View {
        VStack(spacing: 10) {
            Logo(size: 60).padding(.bottom, 8)
            Text(title).heading(22).foregroundStyle(Color.ink)
            Text(text).foregroundStyle(Color.dim).multilineTextAlignment(.center).frame(maxWidth: 340)
        }
        .padding(40).frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
