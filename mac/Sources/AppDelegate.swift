import AppKit

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private var windows: [CanvasWindow] = []
    private let recentMenu = NSMenu(title: "Open Recent")
    private var openedFromLaunch = false

    private var recents: [String] {
        get { UserDefaults.standard.stringArray(forKey: "recents") ?? [] }
        set { UserDefaults.standard.set(Array(newValue.prefix(10)), forKey: "recents") }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = buildMenu()
        NSApp.activate(ignoringOtherApps: true)
        // A folder given on the command line (the binary started directly, not through `open`).
        var isDir: ObjCBool = false
        for arg in CommandLine.arguments.dropFirst() where !arg.hasPrefix("-") {
            if FileManager.default.fileExists(atPath: arg, isDirectory: &isDir), isDir.boolValue {
                openedFromLaunch = true
                open(URL(fileURLWithPath: arg))
            }
        }
        // `open -a Taste <folder>` delivers the folder through application(_:open:) just after launch.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
            guard !self.openedFromLaunch, self.windows.isEmpty else { return }
            if let last = self.recents.first(where: { self.hasTaste($0) }) {
                self.open(URL(fileURLWithPath: last))
            } else {
                self.chooseProject(nil)
            }
        }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        openedFromLaunch = true
        for url in urls { open(url) }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag { chooseProject(nil) }
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    func applicationWillTerminate(_ notification: Notification) {
        for w in windows { w.close() }
    }

    // MARK: projects

    private func hasTaste(_ path: String) -> Bool {
        FileManager.default.fileExists(atPath: path + "/taste/taste.json") || FileManager.default.fileExists(atPath: path + "/taste.json")
    }

    private func open(_ url: URL) {
        var dir = url.standardizedFileURL
        if dir.lastPathComponent == "taste", FileManager.default.fileExists(atPath: dir.path + "/taste.json") {
            dir = dir.deletingLastPathComponent()
        }
        if let existing = windows.first(where: { $0.project == dir }) {
            existing.window.makeKeyAndOrderFront(nil)
            existing.revive()
            return
        }
        guard hasTaste(dir.path) else {
            let alert = NSAlert()
            alert.messageText = "\(dir.lastPathComponent) has no taste folder yet"
            alert.informativeText = "Run this in the project first:\n\ntaste init"
            alert.runModal()
            return
        }
        let w = CanvasWindow(project: dir)
        w.onClose = { [weak self] closed in self?.windows.removeAll { $0 === closed } }
        windows.append(w)
        recents = [dir.path] + recents.filter { $0 != dir.path }
    }

    @objc func chooseProject(_ sender: Any?) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.message = "Choose a project that has a taste folder"
        panel.prompt = "Open"
        if panel.runModal() == .OK, let url = panel.url { open(url) }
    }

    @objc func openRecent(_ sender: NSMenuItem) {
        if let path = sender.representedObject as? String { open(URL(fileURLWithPath: path)) }
    }

    @objc func clearRecents(_ sender: Any?) { recents = [] }

    @objc func reload(_ sender: Any?) {
        windows.first { $0.window.isKeyWindow }?.reload()
    }

    @objc func revealProject(_ sender: Any?) {
        if let w = windows.first(where: { $0.window.isKeyWindow }) {
            NSWorkspace.shared.activateFileViewerSelecting([w.project.appendingPathComponent("taste")])
        }
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        guard menu === recentMenu else { return }
        menu.removeAllItems()
        for path in recents where hasTaste(path) {
            let item = NSMenuItem(title: (path as NSString).abbreviatingWithTildeInPath, action: #selector(openRecent(_:)), keyEquivalent: "")
            item.representedObject = path
            item.target = self
            menu.addItem(item)
        }
        if menu.items.isEmpty {
            menu.addItem(NSMenuItem(title: "No Recent Projects", action: nil, keyEquivalent: ""))
        } else {
            menu.addItem(.separator())
            let clear = NSMenuItem(title: "Clear Menu", action: #selector(clearRecents(_:)), keyEquivalent: "")
            clear.target = self
            menu.addItem(clear)
        }
    }

    // MARK: menu

    private func buildMenu() -> NSMenu {
        let main = NSMenu()
        func add(_ title: String, _ build: (NSMenu) -> Void) {
            let item = NSMenuItem()
            let menu = NSMenu(title: title)
            build(menu)
            item.submenu = menu
            main.addItem(item)
        }
        func mine(_ title: String, _ action: Selector, _ key: String, _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
            item.keyEquivalentModifierMask = mods
            item.target = self
            return item
        }

        add("Taste") { m in
            m.addItem(withTitle: "About Taste", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
            m.addItem(.separator())
            m.addItem(withTitle: "Hide Taste", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
            let others = m.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
            others.keyEquivalentModifierMask = [.command, .option]
            m.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
            m.addItem(.separator())
            m.addItem(withTitle: "Quit Taste", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        }
        add("File") { m in
            m.addItem(mine("Open Project…", #selector(chooseProject(_:)), "o"))
            let recent = NSMenuItem(title: "Open Recent", action: nil, keyEquivalent: "")
            recentMenu.delegate = self
            recent.submenu = recentMenu
            m.addItem(recent)
            m.addItem(.separator())
            m.addItem(mine("Show Project in Finder", #selector(revealProject(_:)), "r", [.command, .shift]))
            m.addItem(.separator())
            m.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        }
        add("Edit") { m in
            m.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
            let redo = m.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
            redo.keyEquivalentModifierMask = [.command, .shift]
            m.addItem(.separator())
            m.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
            m.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
            m.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
            m.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        }
        add("View") { m in
            m.addItem(mine("Reload Canvas", #selector(reload(_:)), "r"))
            m.addItem(.separator())
            let full = m.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
            full.keyEquivalentModifierMask = [.command, .control]
        }
        add("Window") { m in
            m.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
            m.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
            m.addItem(.separator())
            m.addItem(withTitle: "Bring All to Front", action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: "")
            NSApp.windowsMenu = m
        }
        return main
    }
}
