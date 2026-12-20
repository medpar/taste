import AppKit
import WebKit

/// Prevents WKUserContentController from strongly retaining MainWindow.
private final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}

private let localHosts: Set<String> = ["127.0.0.1", "localhost", "::1", "[::1]"]
private let externalSchemes: Set<String> = ["http", "https", "mailto"]

/// The one Taste window: your designs, or a project's canvas, in one web view under a transparent title bar.
/// The page's tab row moves between projects; the app finds or starts each project's canvas and shows it here.
final class MainWindow: NSObject, NSWindowDelegate, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    let window: NSWindow
    private let web: WKWebView
    private let status = NSTextField(labelWithString: "")
    private let seed: [String]
    private var home = Server()
    private var homeURL: URL?
    /// The canvases this window started, by project folder, with MRU eviction to bound memory.
    private var canvases: [String: Server] = [:]
    private var canvasOrder: [String] = []
    private static let maxCanvases = 4
    /// The project on screen; nil on your designs.
    private(set) var project: URL?
    /// Counts what was asked for, so a server that answers late does not replace a newer choice.
    private var ticket = 0
    private var retried = false
    private var loads = 0
    /// The page asks to open a project (and a page of it), or to pick a folder.
    var onOpen: ((URL, String?) -> Void)?
    var onChoose: ((Bool) -> Void)?

    init(seed: [String]) {
        self.seed = seed
        let config = WKWebViewConfiguration()
        // Marks the page as running in the app before it draws, so the tab row leaves room for the window buttons.
        config.userContentController.addUserScript(WKUserScript(source: "document.documentElement.classList.add('native')", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        web = WKWebView(frame: .zero, configuration: config)
        web.allowsMagnification = false

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.title = "Taste"
        window.minSize = NSSize(width: 760, height: 480)
        window.isReleasedWhenClosed = false
        window.tabbingMode = .disallowed
        window.backgroundColor = .windowBackgroundColor
        // An empty compact toolbar makes the title bar as tall as the page's tab row, which centres the window buttons on it.
        let toolbar = NSToolbar(identifier: "taste")
        toolbar.showsBaselineSeparator = false
        window.toolbar = toolbar
        window.toolbarStyle = .unifiedCompact
        super.init()

        config.userContentController.add(WeakScriptHandler(self), name: "taste")
        web.uiDelegate = self
        web.navigationDelegate = self
        window.delegate = self

        let content = NSView()
        for view in [web, status] as [NSView] {
            view.translatesAutoresizingMaskIntoConstraints = false
            content.addSubview(view)
        }
        status.textColor = .secondaryLabelColor
        status.alignment = .center
        status.maximumNumberOfLines = 0
        status.preferredMaxLayoutWidth = 520
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            web.topAnchor.constraint(equalTo: content.topAnchor),
            web.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            status.centerXAnchor.constraint(equalTo: content.centerXAnchor),
            status.centerYAnchor.constraint(equalTo: content.centerYAnchor),
            status.widthAnchor.constraint(lessThanOrEqualToConstant: 520),
        ])
        window.contentView = content
        web.isHidden = true

        if !window.setFrameUsingName("taste.main") { window.center() }
        window.setFrameAutosaveName("taste.main")
    }

    func show() {
        window.makeKeyAndOrderFront(nil)
    }

    /// Your designs, in this window. The list is read again each time.
    func showHome() {
        project = nil
        window.title = "Taste"
        window.representedURL = nil
        ticket += 1
        let mine = ticket
        if let homeURL { return load(homeURL) }
        wait("Opening your designs")
        home.stop()
        home = Server()
        home.startHome(seed: seed) { [weak self] result in
            guard let self, mine == self.ticket else { return }
            switch result {
            case .success(let url):
                self.homeURL = url
                self.load(url)
            case .failure(let failure):
                self.fail(failure.message)
            }
        }
    }

    /// A project's canvas, on one of its pages when `page` names one. The canvas that already runs for it, or a new one.
    func show(project dir: URL, page: String?) {
        project = dir
        window.title = dir.lastPathComponent
        window.representedURL = dir
        ticket += 1
        let mine = ticket
        let name = dir.lastPathComponent
        Server.running(project: dir) { [weak self] url in
            guard let self, mine == self.ticket else { return }
            if let url { return self.load(MainWindow.url(url, page: page)) }
            self.wait("Opening \(name)")
            // Starting the server from the app reads the project folder, and the first time macOS asks about that.
            let slow = DispatchWorkItem { [weak self] in
                guard let self, mine == self.ticket, self.web.isHidden else { return }
                self.status.stringValue = "Opening \(name)\n\nIf macOS asks whether Taste may access this folder, choose Allow."
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 3, execute: slow)
            let key = dir.resolvingSymlinksInPath().path
            self.canvases[key]?.stop()
            let server = Server()
            self.canvases[key] = server
            self.canvasOrder.removeAll { $0 == key }
            self.canvasOrder.append(key)
            while self.canvasOrder.count > MainWindow.maxCanvases {
                let oldest = self.canvasOrder.removeFirst()
                self.canvases.removeValue(forKey: oldest)?.stop()
            }
            server.start(project: dir, checkExisting: false) { [weak self] result in
                slow.cancel()
                guard let self, mine == self.ticket else { return }
                switch result {
                case .success(let url):
                    self.load(MainWindow.url(url, page: page))
                case .failure(let failure):
                    let denied = failure.message.contains("EPERM") || failure.message.localizedCaseInsensitiveContains("operation not permitted")
                    self.fail(denied
                        ? "Taste is not allowed to read \(name).\n\nTurn it on in System Settings, Privacy & Security, Files and Folders, or run taste open in the project."
                        : failure.message)
                }
            }
        }
    }

    private static func url(_ base: URL, page: String?) -> URL {
        guard let page, !page.isEmpty, var parts = URLComponents(url: base, resolvingAgainstBaseURL: false) else { return base }
        parts.path = "/"
        parts.queryItems = [URLQueryItem(name: "page", value: page)]
        return parts.url ?? base
    }

    private func load(_ url: URL) {
        web.load(URLRequest(url: url))
    }

    /// While a canvas starts, the window says what it waits for.
    private func wait(_ text: String) {
        status.stringValue = text
        status.isHidden = false
        web.isHidden = true
    }

    private func fail(_ message: String) {
        web.isHidden = true
        status.isHidden = false
        status.stringValue = message + "\n\nFile, Your Designs (⇧⌘H) goes back to the list."
    }

    /// Reloads the page, or finds the canvas again when its server is gone.
    func reload() {
        if web.url == nil || web.isHidden {
            if let project { show(project: project, page: nil) } else { showHome() }
        } else {
            web.reload()
        }
    }

    /// ⌘W: the page closes the tab on screen; on your designs there is none, and the window closes.
    func closeTab() {
        guard !web.isHidden else { return window.performClose(nil) }
        web.evaluateJavaScript("window.tasteTabs ? window.tasteTabs.close() : false") { [weak self] result, _ in
            if (result as? Bool) != true { self?.window.performClose(nil) }
        }
    }

    /// When Taste quits: the canvases it started stop.
    func close() {
        home.stop()
        for server in canvases.values { server.stop() }
    }

    // MARK: web view

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        status.isHidden = true
        web.isHidden = false
        retried = false
        window.makeFirstResponder(web)
        if window.styleMask.contains(.fullScreen) { web.evaluateJavaScript("document.documentElement.classList.add('fullscreen')") }
        if let path = ProcessInfo.processInfo.environment["TASTE_SNAPSHOT"], loads < 8 {
            loads += 1
            let out = path.hasSuffix(".png") ? String(path.dropLast(4)) + "-\(loads).png" : "\(path)-\(loads).png"
            snapshot(to: out, step: loads)
        }
    }

    /// A server that went away (the computer slept, a canvas was stopped): find or start it once more.
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        // A newer page was asked for before this one loaded.
        if (error as NSError).code == NSURLErrorCancelled { return }
        if retried { return fail(error.localizedDescription) }
        retried = true
        if let project {
            show(project: project, page: nil)
        } else {
            homeURL = nil
            showHome()
        }
    }

    /// For checking a build without a person at the screen: after each page loads, writes it to a PNG
    /// (TASTE_SNAPSHOT, numbered), prints where the window buttons sit and how many windows show,
    /// then runs the script TASTE_EVAL_<n>, which may move on to the next page.
    private func snapshot(to path: String, step: Int) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
            self.web.takeSnapshot(with: nil) { image, _ in
                if let tiff = image?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
                    try? png.write(to: URL(fileURLWithPath: path))
                }
                let close = self.window.standardWindowButton(.closeButton)
                let zoom = self.window.standardWindowButton(.zoomButton)
                let frame = close.map { $0.convert($0.bounds, to: nil) } ?? .zero
                let right = zoom.map { $0.convert($0.bounds, to: nil).maxX } ?? 0
                let height = self.window.frame.height
                let shown = NSApp.windows.filter { $0.isVisible }.count
                print("TASTE_SNAPSHOT \(step) \(self.web.url?.absoluteString ?? "") windows \(shown), buttons centre \(height - frame.midY) from top, right edge \(right), title bar \(height - self.window.contentLayoutRect.height)")
                fflush(stdout)
                if let js = ProcessInfo.processInfo.environment["TASTE_EVAL_\(step)"] {
                    self.web.evaluateJavaScript(js) { value, error in
                        print("TASTE_EVAL \(step) \(value ?? error?.localizedDescription ?? "nil")")
                        fflush(stdout)
                    }
                }
            }
        }
    }

    /// The page asks to move or zoom the window, to show your designs, or to open a project.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, localHosts.contains(message.frameInfo.securityOrigin.host) else { return }
        if let what = message.body as? String {
            switch what {
            case "drag": if let event = NSApp.currentEvent, event.type == .leftMouseDown { window.performDrag(with: event) }
            case "zoom": window.zoom(nil)
            case "home": showHome()
            default: break
            }
            return
        }
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        let repo = (body["repo"] as? String).map { URL(fileURLWithPath: $0) }
        switch type {
        case "open": if let repo { onOpen?(repo, body["page"] as? String) }
        case "reveal": if let repo { NSWorkspace.shared.activateFileViewerSelecting([repo.appendingPathComponent("taste")]) }
        case "choose": onChoose?(body["create"] as? Bool ?? false)
        default: break
        }
    }

    /// File inputs on the page, such as importing a tokens file.
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.directoryURL = project
        panel.beginSheetModal(for: window) { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    /// Links that leave Taste open in the default browser.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.targetFrame?.isMainFrame == true, let url = action.request.url, let host = url.host, !localHosts.contains(host) {
            if let scheme = url.scheme?.lowercased(), externalSchemes.contains(scheme) { NSWorkspace.shared.open(url) }
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, let scheme = url.scheme?.lowercased(), externalSchemes.contains(scheme) {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    // MARK: window

    func windowDidEnterFullScreen(_ notification: Notification) {
        web.evaluateJavaScript("document.documentElement.classList.add('fullscreen')")
    }

    func windowDidExitFullScreen(_ notification: Notification) {
        web.evaluateJavaScript("document.documentElement.classList.remove('fullscreen')")
    }

    /// Closing the window only hides it: the Dock brings it back as it was.
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        window.orderOut(nil)
        return false
    }
}
