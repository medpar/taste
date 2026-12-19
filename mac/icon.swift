import AppKit

// Draws the app icon at every size macOS wants: `swift icon.swift <iconset dir>`.
// A solid artboard with a blue comment pinned to its corner, on the dark tile the canvas chrome uses.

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

    // The artboard: a solid square. Positions follow ui/icon.svg, whose 64-unit tile is 824 px here.
    let u = 824 * s / 64
    let x0 = 100 * s, top = 924 * s
    let board = NSBezierPath(roundedRect: NSRect(x: x0 + 13.5 * u, y: top - 50.5 * u, width: 22 * u, height: 22 * u), xRadius: 3 * u, yRadius: 3 * u)
    NSColor(white: 0.95, alpha: 1).setFill()
    board.fill()

    // The comment pin on its top-right corner: a circle with its lower-left corner squared off, as on the canvas.
    // A ring in the tile's colour cuts it from the board.
    let r = 7.5 * u
    let cx = x0 + 43 * u
    let cy = top - 21 * u
    let pin = NSBezierPath()
    pin.move(to: NSPoint(x: cx - r, y: cy - r))
    pin.line(to: NSPoint(x: cx, y: cy - r))
    pin.appendArc(withCenter: NSPoint(x: cx, y: cy), radius: r, startAngle: 270, endAngle: 180, clockwise: false)
    pin.close()
    pin.lineJoinStyle = .round
    NSColor(red: 0.105, green: 0.112, blue: 0.125, alpha: 1).setStroke()
    pin.lineWidth = 3.5 * u
    pin.stroke()
    NSColor(red: 0.24, green: 0.48, blue: 0.97, alpha: 1).setFill() // #3d7bf7
    pin.fill()

    // A soft light from above, over everything, so the ring stays the colour of the tile around it.
    NSGradient(starting: NSColor(white: 1, alpha: 0.07), ending: NSColor(white: 1, alpha: 0))!.draw(in: path, angle: -90)

    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])!
}

let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "."
for (name, px) in [("16x16", 16), ("16x16@2x", 32), ("32x32", 32), ("32x32@2x", 64), ("128x128", 128), ("128x128@2x", 256), ("256x256", 256), ("256x256@2x", 512), ("512x512", 512), ("512x512@2x", 1024)] {
    try! draw(px).write(to: URL(fileURLWithPath: "\(out)/icon_\(name).png"))
}
