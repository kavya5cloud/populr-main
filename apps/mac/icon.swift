import AppKit
// Draws the app's icon: Populr's paper plane on ink, in the shape Mac icons have.
let out = URL(fileURLWithPath: CommandLine.arguments[1])
try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let px = size * scale, s = CGFloat(px)
        let c = CGContext(data: nil, width: px, height: px, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        let tile = CGRect(x: s * 0.098, y: s * 0.098, width: s * 0.804, height: s * 0.804)
        c.addPath(CGPath(roundedRect: tile, cornerWidth: tile.width * 0.225, cornerHeight: tile.width * 0.225, transform: nil))
        c.setFillColor(CGColor(srgbRed: 0.078, green: 0.082, blue: 0.075, alpha: 1)); c.fillPath()
        let box = tile.insetBy(dx: tile.width * 0.2, dy: tile.width * 0.2)
        let at = { (x: CGFloat, y: CGFloat) in CGPoint(x: box.minX + x / 24 * box.width, y: box.maxY - y / 24 * box.height) }
        c.move(to: at(3.6, 10.1)); c.addLine(to: at(20.4, 3.4)); c.addLine(to: at(13.3, 20.2)); c.addLine(to: at(11.4, 12.6)); c.closePath()
        c.setLineJoin(.round); c.setLineWidth(box.width * 0.075)
        c.setFillColor(.white); c.setStrokeColor(.white); c.drawPath(using: .fillStroke)
        let png = NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!
        try png.write(to: out.appendingPathComponent("icon_\(size)x\(size)\(scale == 2 ? "@2x" : "").png"))
    }
}
