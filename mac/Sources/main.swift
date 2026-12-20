import AppKit

// Taste.app: a native window around the same canvas the browser shows.
// The app starts `taste serve` for a project folder and points a web view at it.

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)

// `kill` and `killall Taste` quit the way ⌘Q does: the canvas stops cleanly and a downloaded update installs.
signal(SIGTERM, SIG_IGN)
let terminate = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
terminate.setEventHandler { NSApp.terminate(nil) }
terminate.resume()

app.run()
