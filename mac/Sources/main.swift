import AppKit

// Taste.app: a native window around the same canvas the browser shows.
// The app starts `taste serve` for a project folder and points a web view at it.

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
