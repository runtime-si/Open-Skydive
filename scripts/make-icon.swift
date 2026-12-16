// Draws the Runtime logo used as the app icon and tray icon.
// Usage: swift scripts/make-icon.swift <out-dir>
import AppKit

let outDir = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "assets"

func color(_ hex: UInt32, _ a: CGFloat = 1) -> NSColor {
    NSColor(srgbRed: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255, alpha: a)
}

func render(size: Int, draw: (CGContext, CGFloat) -> Void) -> NSBitmapImageRep {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8,
                               samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
                               bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    draw(NSGraphicsContext.current!.cgContext, CGFloat(size))
    NSGraphicsContext.restoreGraphicsState()
    return rep
}

func drawR(_ s: CGFloat, rect: CGRect, fill: NSColor) {
    let font = NSFont.systemFont(ofSize: s, weight: .heavy)
    let desc = font.fontDescriptor.withDesign(.rounded) ?? font.fontDescriptor
    let rounded = NSFont(descriptor: desc, size: s) ?? font
    let str = NSAttributedString(string: "R", attributes: [.font: rounded, .foregroundColor: fill])
    let b = str.size()
    str.draw(at: CGPoint(x: rect.midX - b.width / 2, y: rect.midY - b.height / 2 + s * 0.02))
}

func write(_ rep: NSBitmapImageRep, _ name: String) {
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(outDir)/\(name)"))
}

let icon = render(size: 1024) { ctx, size in
    let inset: CGFloat = 100
    let tile = CGRect(x: inset, y: inset, width: size - 2 * inset, height: size - 2 * inset)
    let squircle = CGPath(roundedRect: tile, cornerWidth: 186, cornerHeight: 186, transform: nil)

    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -10), blur: 24, color: color(0x000000, 0.3).cgColor)
    ctx.addPath(squircle)
    ctx.setFillColor(color(0x0E1116).cgColor)
    ctx.fillPath()
    ctx.restoreGState()

    ctx.saveGState()
    ctx.addPath(squircle)
    ctx.clip()
    let space = CGColorSpaceCreateDeviceRGB()
    let sky = CGGradient(colorsSpace: space, colors: [color(0x38BDF8, 0.55).cgColor, color(0x38BDF8, 0).cgColor] as CFArray,
                         locations: [0, 1])!
    ctx.drawRadialGradient(sky, startCenter: CGPoint(x: 300, y: 760), startRadius: 0,
                           endCenter: CGPoint(x: 300, y: 760), endRadius: 620, options: [])
    let dusk = CGGradient(colorsSpace: space, colors: [color(0x8B5CF6, 0.5).cgColor, color(0x8B5CF6, 0).cgColor] as CFArray,
                          locations: [0, 1])!
    ctx.drawRadialGradient(dusk, startCenter: CGPoint(x: 780, y: 260), startRadius: 0,
                           endCenter: CGPoint(x: 780, y: 260), endRadius: 560, options: [])
    ctx.restoreGState()

    ctx.addPath(squircle)
    ctx.setStrokeColor(color(0xFFFFFF, 0.1).cgColor)
    ctx.setLineWidth(3)
    ctx.strokePath()

    drawR(560, rect: tile, fill: color(0xF8FAFC))

    // The agent's cursor dot.
    ctx.setFillColor(color(0x38BDF8).cgColor)
    ctx.fillEllipse(in: CGRect(x: 690, y: 250, width: 86, height: 86))
}
write(icon, "icon.png")

for (size, name) in [(16, "trayTemplate.png"), (32, "trayTemplate@2x.png")] {
    let rep = render(size: size) { _, s in
        drawR(s * 1.05, rect: CGRect(x: 0, y: 0, width: s, height: s), fill: .black)
    }
    write(rep, name)
}
