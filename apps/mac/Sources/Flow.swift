import MetalKit
import SwiftUI

// The light behind the glass: sheets of silk that drift, drawn on the graphics chip.
// Its color says how a website is doing. Green is in order, gold has things worth fixing,
// and it turns to ember when something is broken.

/// What the light is doing. The views say what they want; the light gets there in its own time.
final class Tide {
    static let shared = Tide()
    /// 0 is in order. `gold` and `ember` rise with what there is to fix.
    fileprivate(set) var gold: Float = 0, ember: Float = 0
    fileprivate var pointer = SIMD2<Float>(0.6, 0.4), near: Float = 0
    fileprivate var pulseAt: CFTimeInterval = -10, stirred: Float = 0
    fileprivate var views = NSHashTable<FlowView>.weakObjects()

    func mood(_ r: Report?) {
        guard let r, r.toFix > 0 else { return set(0, 0) }
        let some = min(1, 0.45 + Float(r.toFix) / 40)
        set(r.errors > 0 ? 0.55 : some, r.errors > 0 ? min(1, 0.55 + Float(r.errors) / 8) : 0)
    }
    private func set(_ g: Float, _ e: Float) { gold = g; ember = e; nudge() }
    func point(_ at: CGPoint?, in size: CGSize) {
        guard let at, size.width > 0, size.height > 0 else { near = 0; return }
        pointer = .init(Float(at.x / size.width), Float(at.y / size.height)); near = 1
    }
    /// A ring that runs through the light, for when something finishes.
    func pulse() { pulseAt = CACurrentMediaTime(); nudge() }
    /// A little push, for a key pressed.
    func stir() { stirred = min(1, stirred + 0.35) }
    private func nudge() { for v in views.allObjects { v.needsDisplay = true } }
}

/// What the drawing code is told for each picture. The order matters: it's the same in `source`.
private struct Told {
    var size = SIMD2<Float>(1, 1), pointer = SIMD2<Float>(0.5, 0.5)
    var time: Float = 0, gold: Float = 0, ember: Float = 0, near: Float = 0, pulse: Float = 1, stir: Float = 0, night: Float = 0
}

final class FlowView: MTKView, MTKViewDelegate {
    private static let kit: (MTLDevice, MTLCommandQueue, MTLRenderPipelineState)? = {
        guard let d = MTLCreateSystemDefaultDevice(), let q = d.makeCommandQueue(), let l = try? d.makeLibrary(source: source, options: nil) else { return nil }
        let p = MTLRenderPipelineDescriptor()
        p.vertexFunction = l.makeFunction(name: "corner"); p.fragmentFunction = l.makeFunction(name: "silk")
        p.colorAttachments[0].pixelFormat = .bgra8Unorm
        return (try? d.makeRenderPipelineState(descriptor: p)).map { (d, q, $0) }
    }()
    static var works: Bool { kit != nil }

    var still = false { didSet { if still != oldValue { pace() } } }
    var night = false { didSet { needsDisplay = true } }
    private var told = Told(), clock: Double = 40, last = CACurrentMediaTime()

    init() {
        super.init(frame: .zero, device: Self.kit?.0)
        colorPixelFormat = .bgra8Unorm; framebufferOnly = true
        clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0)
        layer?.isOpaque = true
        told.gold = Tide.shared.gold; told.ember = Tide.shared.ember
        autoResizeDrawable = false; delegate = self
        Tide.shared.views.add(self)
        for n in [NSWindow.didChangeOcclusionStateNotification, NSApplication.didBecomeActiveNotification, NSApplication.didResignActiveNotification, .NSProcessInfoPowerStateDidChange] {
            NotificationCenter.default.addObserver(self, selector: #selector(changed), name: n, object: nil)
        }
        pace()
    }
    required init(coder: NSCoder) { fatalError() }
    deinit { NotificationCenter.default.removeObserver(self) }
    @objc private func changed() { DispatchQueue.main.async { [weak self] in self?.pace() } }
    override var mouseDownCanMoveWindow: Bool { true }
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
    override func viewDidMoveToWindow() { super.viewDidMoveToWindow(); fit(); pace() }
    override func setFrameSize(_ s: NSSize) { super.setFrameSize(s); fit() }

    /// The light is soft, so an eighth of a sharp screen's pixels is plenty.
    private func fit() {
        let k = 0.7
        drawableSize = CGSize(width: max(1, bounds.width * k), height: max(1, bounds.height * k)); needsDisplay = true
    }
    /// Smooth in front, slower behind other windows, and stopped when nobody can see it or the Mac is saving power.
    private func pace() {
        #if SNAP
        let seen = true, front = true
        #else
        let seen = window?.occlusionState.contains(.visible) ?? false, front = NSApp.isActive
        #endif
        let stop = still || ProcessInfo.processInfo.isLowPowerModeEnabled
        preferredFramesPerSecond = front ? 40 : 15
        enableSetNeedsDisplay = stop; isPaused = stop || !seen
        last = CACurrentMediaTime(); needsDisplay = true
    }

    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}
    func draw(in view: MTKView) {
        guard let (_, queue, pipe) = Self.kit, let pass = currentRenderPassDescriptor, let d = currentDrawable, let b = queue.makeCommandBuffer(), let e = b.makeRenderCommandEncoder(descriptor: pass) else { return }
        let now = CACurrentMediaTime(), step = min(0.1, now - last), tide = Tide.shared
        last = now
        if isPaused { told.gold = tide.gold; told.ember = tide.ember; told.near = 0; told.pulse = 1; told.stir = 0 } else {
            let go = { (a: inout Float, b: Float, pace: Double) in a += (b - a) * Float(1 - exp(-step * pace)) }
            go(&told.gold, tide.gold, 1.6); go(&told.ember, tide.ember, 1.6); go(&told.near, tide.near, 3)
            go(&told.pointer.x, tide.pointer.x, 5); go(&told.pointer.y, tide.pointer.y, 5)
            tide.stirred *= Float(exp(-step * 1.8))
            told.stir = tide.stirred; told.pulse = Float(min(1, (now - tide.pulseAt) / 1.9))
            clock += step * (1 + Double(told.stir) * 2.5)
        }
        told.time = Float(clock); told.night = night ? 1 : 0
        told.size = .init(Float(drawableSize.width), Float(drawableSize.height))
        e.setRenderPipelineState(pipe); e.setFragmentBytes(&told, length: MemoryLayout<Told>.stride, index: 0)
        e.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3); e.endEncoding()
        b.present(d); b.commit()
    }

    private static let source = """
    #include <metal_stdlib>
    using namespace metal;
    struct Told { float2 size, pointer; float time, gold, ember, near, pulse, stir, night; };
    struct V { float4 at [[position]]; };
    vertex V corner(uint i [[vertex_id]]) { V v; v.at = float4(float2((i << 1) & 2, i & 2) * 2.0 - 1.0, 0, 1); return v; }

    static float3 mood(float3 calm, float3 gold, float3 ember, constant Told& t) { return mix(mix(calm, gold, t.gold), ember, t.ember); }
    // Mixes the way light does, so two strong colors don't meet in a muddy one.
    static float3 blend(float3 a, float3 b, float k) { return sqrt(mix(a * a, b * b, k)); }

    // One sheet lying over the last: a curved edge that catches the light, falling into shade behind it.
    static float3 sheet(float3 under, float2 p, float angle, float lift, float bend, float speed, float soft, float3 lit, float3 shade, float3 glow, float time) {
        float c = cos(angle), s = sin(angle);
        float2 q = float2(c * p.x + s * p.y, -s * p.x + c * p.y);
        float edge = lift + bend * sin(q.x * 1.55 + time * speed) + bend * 0.45 * sin(q.x * 3.1 - time * speed * 0.7 + 1.7);
        float d = q.y - edge, along = 0.5 + 0.5 * sin(q.x * 1.3 + time * 0.13);
        float body = exp(-max(d, 0.0) * 2.3) * (0.62 + 0.38 * along);
        // The light itself: bright at the edge, gone a little way in, and stronger in some places than others.
        float3 col = blend(blend(shade, lit, body), glow, exp(-max(d, 0.0) * 9.0) * (0.10 + 0.62 * along * along));
        return mix(under * (1.0 - 0.34 * exp(min(d, 0.0) * 5.0) * (1.0 - smoothstep(-0.02, soft, d))), col, smoothstep(-0.006, soft, d));
    }

    static float3 silks(float2 p, constant Told& t) {
        float k = t.time;
        float3 deep = mood(float3(0.010, 0.115, 0.115), float3(0.012, 0.110, 0.135), float3(0.020, 0.075, 0.120), t);
        float3 sea  = mood(float3(0.020, 0.380, 0.410), float3(0.030, 0.350, 0.440), float3(0.020, 0.310, 0.420), t);
        float3 leaf = mood(float3(0.080, 0.600, 0.430), float3(0.110, 0.560, 0.450), float3(0.990, 0.330, 0.270), t);
        float3 glow = mood(float3(0.700, 0.980, 0.740), float3(1.000, 0.800, 0.420), float3(1.000, 0.680, 0.470), t);
        float3 mist = mood(float3(0.180, 0.720, 0.580), float3(0.180, 0.640, 0.580), float3(0.110, 0.570, 0.550), t);
        float3 col = blend(mist, sea, smoothstep(-0.95, 0.55, p.y + 0.35 * p.x + 0.12 * sin(k * 0.09)));
        col = sheet(col, p, -0.50, -0.42, 0.20, 0.110, 0.30, mist, sea, glow, k);
        col = sheet(col, p, -0.72,  0.02, 0.17, 0.085, 0.10, leaf, mix(deep, float3(0.260, 0.045, 0.085), t.ember), glow, k + 9.0);
        col = sheet(col, p, -0.34,  0.40, 0.15, 0.125, 0.05, blend(sea, mist, 0.5), deep, glow, k + 23.0);
        col = sheet(col, p, -0.62,  0.86, 0.12, 0.100, 0.16, mix(leaf, mist, 0.5 * t.ember), deep, glow, k + 41.0);
        return max(0.0, mix(float3(dot(col, float3(0.30, 0.59, 0.11))), col, 1.16));
    }

    fragment float4 silk(V v [[stage_in]], constant Told& t [[buffer(0)]]) {
        float2 uv = v.at.xy / t.size;
        float grain = fract(sin(dot(v.at.xy, float2(12.9898, 78.233))) * 43758.5453) - 0.5;
        float wide = t.size.x / t.size.y;
        float2 p = (uv - 0.5) * float2(wide, 1.0) * 1.5, at = (t.pointer - 0.5) * float2(wide, 1.0) * 1.5, away = p - at;
        // The silk gives a little under the pointer.
        float close = exp(-dot(away, away) * 3.2) * t.near;
        p -= away * close * 0.22;
        float r = length(p - float2(0.2, 0.1)), ring = exp(-pow((r - t.pulse * 2.4) * 4.5, 2.0)) * (1.0 - t.pulse);
        p += normalize(p + 0.001) * ring * 0.10;
        float3 col = silks(p, t) + ring * 0.13 + close * 0.045;
        // Deeper on the left, where white words lie straight on it.
        col *= mix(0.96, 0.66, t.night) * mix(0.62, 1.0, smoothstep(0.10, 0.52, uv.x));
        return float4(col + grain * 0.016, 1.0);
    }
    """
}

private struct Silk: NSViewRepresentable {
    var still: Bool; var night: Bool
    func makeNSView(context: Context) -> FlowView { let v = FlowView(); v.still = still; v.night = night; return v }
    func updateNSView(_ v: FlowView, context: Context) { v.still = still; if v.night != night { v.night = night } }
}

/// The light, the size of the window. The desktop shows through it a little, unless the Mac is set not to.
struct Flow: View {
    @Environment(\.accessibilityReduceMotion) private var still
    @Environment(\.accessibilityReduceTransparency) private var solid
    var night: Bool
    var body: some View {
        ZStack {
            if !solid { Behind() }
            Group { if FlowView.works { Silk(still: still, night: night) } else { Light() } }.opacity(solid ? 1 : 0.94)
        }
        .accessibilityHidden(true)
    }
}
private struct Behind: NSViewRepresentable {
    func makeNSView(context: Context) -> NSVisualEffectView { let v = NSVisualEffectView(); v.material = .fullScreenUI; v.blendingMode = .behindWindow; v.state = .active; return v }
    func updateNSView(_ v: NSVisualEffectView, context: Context) {}
}

/// Words with light passing over them.
struct Shimmer: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var still
    private func beam(_ t: Double) -> LinearGradient {
        let x: Double = t.truncatingRemainder(dividingBy: 2.2) / 2.2 * 1.8 - 0.4
        func stop(_ c: Color, _ at: Double) -> Gradient.Stop { Gradient.Stop(color: c, location: min(1, max(0, at))) }
        return LinearGradient(stops: [stop(.clear, x - 0.28), stop(.white, x), stop(.clear, x + 0.28)], startPoint: .leading, endPoint: .trailing)
    }
    func body(content: Content) -> some View {
        if still { content } else {
            content.opacity(0.62).overlay {
                TimelineView(.animation(minimumInterval: 1 / 30)) { t in content.mask { beam(t.date.timeIntervalSinceReferenceDate) } }.accessibilityHidden(true)
            }
        }
    }
}
