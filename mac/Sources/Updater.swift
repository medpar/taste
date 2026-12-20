import AppKit

#if canImport(Sparkle)
import Sparkle

/// Keeps a downloaded copy of Taste up to date, the way other Mac apps update themselves: it checks the
/// signed feed on GitHub once a day, downloads a new version in the background and installs it when you quit.
/// Only release builds carry Sparkle; a copy built from source (`bash mac/build.sh`) never replaces itself.
final class Updater: NSObject {
    private let controller = SPUStandardUpdaterController(startingUpdater: true, updaterDelegate: nil, userDriverDelegate: nil)

    /// "Check for Updates…", for the app menu.
    func menuItem() -> NSMenuItem? {
        let item = NSMenuItem(title: "Check for Updates…", action: #selector(SPUStandardUpdaterController.checkForUpdates(_:)), keyEquivalent: "")
        item.target = controller
        return item
    }
}
#else
/// A build from source has no updater and no menu item for one.
final class Updater: NSObject {
    func menuItem() -> NSMenuItem? { nil }
}
#endif
