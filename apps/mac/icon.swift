import AppKit
// Draws the app's icon: Populr's paper plane in its green light, in the shape Mac icons have.
let out = URL(fileURLWithPath: CommandLine.arguments[1])
try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
let beams: [(CGFloat, [(UInt32, CGFloat, CGFloat)])] = [
    (125, [(0x10392a, 1, 0), (0x2f6a4c, 1, 0.42), (0x1d4c39, 1, 0.66), (0x0e3325, 1, 1)]),
    (112, [(0xc3d3a0, 0, 0.62), (0xc3d3a0, 0.42, 0.80), (0xc3d3a0, 0, 0.98)]),
    (118, [(0x9fd0b2, 0, 0.18), (0x9fd0b2, 0.5, 0.36), (0x9fd0b2, 0, 0.54)]),
]
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let px = size * scale, s = CGFloat(px)
        let c = CGContext(data: nil, width: px, height: px, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        let tile = CGRect(x: s * 0.098, y: s * 0.098, width: s * 0.804, height: s * 0.804)
        c.addPath(CGPath(roundedRect: tile, cornerWidth: tile.width * 0.225, cornerHeight: tile.width * 0.225, transform: nil))
        c.saveGState(); c.clip()
        // The same light as the pictures on trypopulr.in, a little brighter so it holds up small.
        for (angle, stops) in beams {
            let a = angle * .pi / 180, x = sin(a), y = cos(a), half = tile.width * (abs(x) + abs(y)) / 2
            let g = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB)!, colors: stops.map { h, o, _ in CGColor(srgbRed: CGFloat(h >> 16 & 255) / 255, green: CGFloat(h >> 8 & 255) / 255, blue: CGFloat(h & 255) / 255, alpha: o) } as CFArray, locations: stops.map(\.2))!
            c.drawLinearGradient(g, start: CGPoint(x: tile.midX - x * half, y: tile.midY - y * half), end: CGPoint(x: tile.midX + x * half, y: tile.midY + y * half), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
        }
        c.restoreGState()
        let box = tile.insetBy(dx: tile.width * 0.19, dy: tile.width * 0.19)
        let at = { (x: CGFloat, y: CGFloat) in CGPoint(x: box.minX + x / 24 * box.width, y: box.maxY - y / 24 * box.height) }
        c.move(to: at(3.6, 10.1)); c.addLine(to: at(20.4, 3.4)); c.addLine(to: at(13.3, 20.2)); c.addLine(to: at(11.4, 12.6)); c.closePath()
        c.setLineJoin(.round); c.setLineWidth(box.width * 0.075)
        c.setFillColor(.white); c.setStrokeColor(.white); c.drawPath(using: .fillStroke)
        let png = NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!
        try png.write(to: out.appendingPathComponent("icon_\(size)x\(size)\(scale == 2 ? "@2x" : "").png"))
    }
}
