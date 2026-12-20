import AppKit

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    /// The one window: your designs, or a project's canvas, with the tabs of every project on top.
    private var main: MainWindow?
    /// Updates a downloaded copy of the app; nothing in a copy built from source.
    private let updater = Updater()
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
        // Opened on its own, Taste starts on your designs.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
            guard !self.openedFromLaunch, self.main?.project == nil else { return }
            self.showHome(nil)
        }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        openedFromLaunch = true
        for url in urls { open(url) }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            if let main { main.show() } else { showHome(nil) }
        }
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    func applicationWillTerminate(_ notification: Notification) {
        main?.close()
    }

    // MARK: projects

    private func hasTaste(_ path: String) -> Bool {
        FileManager.default.fileExists(atPath: path + "/taste/taste.json") || FileManager.default.fileExists(atPath: path + "/taste.json")
    }

    /// The window, made the first time. The first time ever, the projects the app opened before join your designs.
    private func window() -> MainWindow {
        if let main { return main }
        let seeded = UserDefaults.standard.bool(forKey: "homeSeeded")
        let w = MainWindow(seed: seeded ? [] : recents.filter { hasTaste($0) })
        if !seeded { UserDefaults.standard.set(true, forKey: "homeSeeded") }
        w.onOpen = { [weak self] url, page in self?.open(url, page: page) }
        w.onChoose = { [weak self] create in create ? self?.newDesign(nil) : self?.chooseProject(nil) }
        main = w
        return w
    }

    /// Your designs, in the window, in place of the canvas.
    @objc func showHome(_ sender: Any?) {
        let w = window()
        w.showHome()
        w.show()
    }

    /// Adds a taste folder to a project off the main thread, the way `taste init` does.
    private func create(in dir: URL, done: @escaping (Bool) -> Void) {
        Server.runAsync(["init", "--project", dir.path], in: dir) { result in
            switch result {
            case .success:
                done(true)
            case .failure(let failure):
                let alert = NSAlert()
                alert.messageText = "Taste could not add a taste folder to \(dir.lastPathComponent)"
                alert.informativeText = failure.message
                alert.runModal()
                done(false)
            }
        }
    }

    private func openReady(_ dir: URL, page: String?) {
        let w = window()
        w.show(project: dir, page: page)
        w.show()
        recents = [dir.path] + recents.filter { $0 != dir.path }
    }

    /// Shows a project in the window, in place of what was there: on `page`, or where it was.
    private func open(_ url: URL, page: String? = nil) {
        var dir = url.standardizedFileURL
        if dir.lastPathComponent == "taste", FileManager.default.fileExists(atPath: dir.path + "/taste.json") {
            dir = dir.deletingLastPathComponent()
        }
        if !hasTaste(dir.path) {
            let alert = NSAlert()
            alert.messageText = "\(dir.lastPathComponent) has no taste folder yet"
            alert.informativeText = "Taste keeps a project's designs in a taste folder inside it, which you commit with your code."
            alert.addButton(withTitle: "Add a Taste Folder")
            alert.addButton(withTitle: "Cancel")
            guard alert.runModal() == .alertFirstButtonReturn else { return }
            create(in: dir) { [weak self] ok in
                if ok { self?.openReady(dir, page: page) }
            }
            return
        }
        openReady(dir, page: page)
    }

    private func pickFolder(message: String, prompt: String) -> URL? {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        panel.message = message
        panel.prompt = prompt
        return panel.runModal() == .OK ? panel.url : nil
    }

    @objc func chooseProject(_ sender: Any?) {
        if let url = pickFolder(message: "Choose a project that has a taste folder", prompt: "Open") { open(url) }
    }

    /// A design for a project: the folder gets a taste folder if it has none, then opens.
    @objc func newDesign(_ sender: Any?) {
        guard let url = pickFolder(message: "Choose the project to design for. Taste adds a taste folder to it.", prompt: "Create") else { return }
        if !hasTaste(url.path) {
            create(in: url) { [weak self] ok in
                if ok { self?.open(url) }
            }
            return
        }
        open(url)
    }

    @objc func openRecent(_ sender: NSMenuItem) {
        if let path = sender.representedObject as? String { open(URL(fileURLWithPath: path)) }
    }

    @objc func clearRecents(_ sender: Any?) { recents = [] }

    @objc func reload(_ sender: Any?) {
        main?.reload()
    }

    @objc func closeTab(_ sender: Any?) {
        main?.closeTab()
    }

    @objc func revealProject(_ sender: Any?) {
        if let project = main?.project {
            NSWorkspace.shared.activateFileViewerSelecting([project.appendingPathComponent("taste")])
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
            if let update = updater.menuItem() { m.addItem(update) }
            m.addItem(.separator())
            m.addItem(withTitle: "Hide Taste", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
            let others = m.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
            others.keyEquivalentModifierMask = [.command, .option]
            m.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
            m.addItem(.separator())
            m.addItem(withTitle: "Quit Taste", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        }
        add("File") { m in
            m.addItem(mine("New Design…", #selector(newDesign(_:)), "n"))
            m.addItem(mine("Open Project…", #selector(chooseProject(_:)), "o"))
            let recent = NSMenuItem(title: "Open Recent", action: nil, keyEquivalent: "")
            recentMenu.delegate = self
            recent.submenu = recentMenu
            m.addItem(recent)
            m.addItem(.separator())
            m.addItem(mine("Your Designs", #selector(showHome(_:)), "h", [.command, .shift]))
            m.addItem(mine("Show Project in Finder", #selector(revealProject(_:)), "r", [.command, .shift]))
            m.addItem(.separator())
            m.addItem(mine("Close Tab", #selector(closeTab(_:)), "w"))
            let close = m.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
            close.keyEquivalentModifierMask = [.command, .shift]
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
