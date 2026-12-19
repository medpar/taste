import AppKit
import WebKit

/// A project window: the canvas in a web view under a transparent title bar.
final class CanvasWindow: NSObject, NSWindowDelegate, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    let project: URL
    let window: NSWindow
    private let web: WKWebView
    private var server = Server()
    private let status = NSTextField(labelWithString: "")
    var onClose: ((CanvasWindow) -> Void)?
    var onHome: (() -> Void)?

    init(project: URL) {
        self.project = project
        let config = WKWebViewConfiguration()
        // Marks the page as running in the app before it draws, so the toolbar leaves room for the window buttons.
        config.userContentController.addUserScript(WKUserScript(source: "document.documentElement.classList.add('native')", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        web = WKWebView(frame: .zero, configuration: config)
        web.setValue(false, forKey: "drawsBackground")
        web.allowsMagnification = false

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.title = project.lastPathComponent
        window.representedURL = project
        window.minSize = NSSize(width: 760, height: 480)
        window.isReleasedWhenClosed = false
        window.tabbingMode = .disallowed
        window.backgroundColor = .windowBackgroundColor
        // An empty compact toolbar makes the title bar as tall as the canvas toolbar, which centres the window buttons on it.
        let toolbar = NSToolbar(identifier: "taste")
        toolbar.showsBaselineSeparator = false
        window.toolbar = toolbar
        window.toolbarStyle = .unifiedCompact
        super.init()

        config.userContentController.add(self, name: "taste")
        web.uiDelegate = self
        web.navigationDelegate = self
        window.delegate = self

        let content = NSView()
        web.translatesAutoresizingMaskIntoConstraints = false
        status.translatesAutoresizingMaskIntoConstraints = false
        status.textColor = .secondaryLabelColor
        status.alignment = .center
        status.maximumNumberOfLines = 0
        status.preferredMaxLayoutWidth = 520
        status.stringValue = "Opening \(project.lastPathComponent)"
        content.addSubview(web)
        content.addSubview(status)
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

        if !window.setFrameUsingName("taste." + project.path) { window.center() }
        window.setFrameAutosaveName("taste." + project.path)
        window.makeKeyAndOrderFront(nil)

        connect()
    }

    /// Shows the canvas that runs for this project, starting one when there is none.
    private func connect() {
        server.stop()
        server = Server()
        web.isHidden = true
        status.isHidden = false
        status.stringValue = "Opening \(project.lastPathComponent)"
        let name = project.lastPathComponent

        // Starting the server from the app reads the project folder, and the first time macOS asks about that.
        let waiting = DispatchWorkItem { [weak self] in
            guard let self, self.web.isHidden else { return }
            self.status.stringValue = "Opening \(name)\n\nIf macOS asks whether Taste may access this folder, choose Allow."
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 3, execute: waiting)

        server.start(project: project) { [weak self] result in
            guard let self else { return }
            waiting.cancel()
            switch result {
            case .success(let url):
                self.web.load(URLRequest(url: url))
            case .failure(let failure):
                self.web.isHidden = true
                self.status.isHidden = false
                let denied = failure.message.contains("EPERM") || failure.message.localizedCaseInsensitiveContains("operation not permitted")
                self.status.stringValue = denied
                    ? "Taste is not allowed to read \(name).\n\nTurn it on in System Settings, Privacy & Security, Files and Folders, or run taste open in the project."
                    : failure.message
            }
        }
    }

    /// Reloads the canvas, or finds it again when the server the window showed is gone.
    func reload() { refresh(reloading: true) }

    /// Called when the project is opened again while its window is up.
    func revive() { refresh(reloading: false) }

    private func refresh(reloading: Bool) {
        Server.running(project: project) { [weak self] url in
            guard let self else { return }
            guard let url else { return self.connect() }
            if self.web.url?.port != url.port {
                self.web.load(URLRequest(url: url))
            } else if reloading {
                self.web.reload()
            }
        }
    }

    func close() {
        server.stop()
    }

    // MARK: web view

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        status.isHidden = true
        web.isHidden = false
        window.makeFirstResponder(web)
        if let path = ProcessInfo.processInfo.environment["TASTE_SNAPSHOT"] { snapshot(to: path) }
    }

    /// For checking a build without a person at the screen: writes the rendered canvas to a PNG
    /// and prints where the window buttons sit over it.
    private func snapshot(to path: String) {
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
                if let js = ProcessInfo.processInfo.environment["TASTE_EVAL"] {
                    self.web.evaluateJavaScript(js) { value, error in
                        print("TASTE_EVAL \(value ?? error?.localizedDescription ?? "nil")")
                        fflush(stdout)
                    }
                }
                print("TASTE_SNAPSHOT buttons centre \(height - frame.midY) from top, right edge \(right), title bar \(height - self.window.contentLayoutRect.height)")
                fflush(stdout)
            }
        }
    }

    /// The page asks to move or zoom the window when its toolbar is dragged or double-clicked.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let what = message.body as? String else { return }
        if what == "drag", let event = NSApp.currentEvent, event.type == .leftMouseDown {
            window.performDrag(with: event)
        } else if what == "zoom" {
            window.zoom(nil)
        } else if what == "home" {
            onHome?()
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

    /// Links that leave the canvas open in the default browser.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.targetFrame?.isMainFrame == true, let url = action.request.url, let host = url.host, host != "127.0.0.1", host != "localhost" {
            NSWorkspace.shared.open(url)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { NSWorkspace.shared.open(url) }
        return nil
    }

    // MARK: window

    func windowDidEnterFullScreen(_ notification: Notification) {
        web.evaluateJavaScript("document.documentElement.classList.add('fullscreen')")
    }

    func windowDidExitFullScreen(_ notification: Notification) {
        web.evaluateJavaScript("document.documentElement.classList.remove('fullscreen')")
    }

    func windowWillClose(_ notification: Notification) {
        server.stop()
        onClose?(self)
    }
}
