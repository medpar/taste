import AppKit

// Draws the app icon at every size macOS wants: `swift icon.swift <iconset dir>`.
// A square artboard with a blue comment pinned to its corner, on the dark tile the canvas chrome uses.

func draw(_ px: Int) -> Data {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let s = CGFloat(px) / 1024

    // The tile, inset the way macOS icons are, with a soft drop shadow.
    let tile = NSRect(x: 100 * s, y: 100 * s, width: 824 * s, height: 824 * s)
    let shadow = NSShadow()
    shadow.shadowColor = NSColor.black.withAlphaComponent(0.28)
    shadow.shadowBlurRadius = 24 * s
    shadow.shadowOffset = NSSize(width: 0, height: -10 * s)
    shadow.set()
    let path = NSBezierPath(roundedRect: tile, xRadius: 186 * s, yRadius: 186 * s)
    NSColor(red: 0.105, green: 0.112, blue: 0.125, alpha: 1).setFill()
    path.fill()
    NSShadow().set()
    NSGradient(starting: NSColor(white: 1, alpha: 0.07), ending: NSColor(white: 1, alpha: 0))!.draw(in: path, angle: -90)

    // The artboard, square.
    let board = NSBezierPath(roundedRect: NSRect(x: 244 * s, y: 244 * s, width: 400 * s, height: 400 * s), xRadius: 34 * s, yRadius: 34 * s)
    board.lineWidth = 46 * s
    NSColor(white: 0.97, alpha: 1).setStroke()
    board.stroke()

    // The comment pin: a circle with its lower-left corner squared off, as on the canvas.
    let r = 124 * s
    let cx = 656 * s
    let cy = 656 * s
    let pin = NSBezierPath()
    pin.move(to: NSPoint(x: cx - r, y: cy - r))
    pin.line(to: NSPoint(x: cx, y: cy - r))
    pin.appendArc(withCenter: NSPoint(x: cx, y: cy), radius: r, startAngle: 270, endAngle: 180, clockwise: false)
    pin.close()
    NSColor(red: 0.105, green: 0.112, blue: 0.125, alpha: 1).setStroke()
    pin.lineWidth = 40 * s
    pin.stroke()
    NSColor(red: 0.24, green: 0.48, blue: 0.97, alpha: 1).setFill() // #3d7bf7
    pin.fill()

    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])!
}

let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "."
for (name, px) in [("16x16", 16), ("16x16@2x", 32), ("32x32", 32), ("32x32@2x", 64), ("128x128", 128), ("128x128@2x", 256), ("256x256", 256), ("256x256@2x", 512), ("512x512", 512), ("512x512@2x", 1024)] {
    try! draw(px).write(to: URL(fileURLWithPath: "\(out)/icon_\(name).png"))
}
