import AppKit
import WebKit

/// The window Taste opens on: your designs, the archive and settings, drawn by the same UI as the canvas.
/// The page asks the app to open a design or pick a folder; the app does what needs a window or a panel.
final class HomeWindow: NSObject, NSWindowDelegate, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    let window: NSWindow
    private let web: WKWebView
    private var server = Server()
    private let status = NSTextField(labelWithString: "")
    private let seed: [String]
    var onOpen: ((URL) -> Void)?
    var onChoose: ((Bool) -> Void)?

    init(seed: [String]) {
        self.seed = seed
        let config = WKWebViewConfiguration()
        config.userContentController.addUserScript(WKUserScript(source: "document.documentElement.classList.add('native')", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        web = WKWebView(frame: .zero, configuration: config)
        web.setValue(false, forKey: "drawsBackground")

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1120, height: 720), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.title = "Taste"
        window.minSize = NSSize(width: 640, height: 420)
        window.isReleasedWhenClosed = false
        window.tabbingMode = .disallowed
        window.backgroundColor = .windowBackgroundColor
        // An empty toolbar makes the title bar as tall as the page's header, which centres the window buttons on it.
        let toolbar = NSToolbar(identifier: "taste.home")
        toolbar.showsBaselineSeparator = false
        window.toolbar = toolbar
        window.toolbarStyle = .unified
        super.init()

        config.userContentController.add(self, name: "taste")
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
        status.preferredMaxLayoutWidth = 480
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            web.topAnchor.constraint(equalTo: content.topAnchor),
            web.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            status.centerXAnchor.constraint(equalTo: content.centerXAnchor),
            status.centerYAnchor.constraint(equalTo: content.centerYAnchor),
            status.widthAnchor.constraint(lessThanOrEqualToConstant: 480),
        ])
        window.contentView = content
        web.isHidden = true

        if !window.setFrameUsingName("taste.home") { window.center() }
        window.setFrameAutosaveName("taste.home")
        connect()
    }

    private func connect() {
        server.stop()
        server = Server()
        server.startHome(seed: seed) { [weak self] result in
            guard let self else { return }
            switch result {
            case .success(let url):
                self.web.load(URLRequest(url: url))
            case .failure(let failure):
                self.web.isHidden = true
                self.status.isHidden = false
                self.status.stringValue = failure.message
            }
        }
    }

    func show() {
        window.makeKeyAndOrderFront(nil)
        if web.url == nil, status.stringValue.isEmpty == false { connect() }
    }

    /// Shows the list again, after the app opened or created a design.
    func refresh() {
        web.evaluateJavaScript("window.tasteHome && window.tasteHome.reload()")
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

    /// For checking a build without a person at the screen: writes the page to a PNG and says where the window buttons sit.
    private func snapshot(to path: String) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
            self.web.takeSnapshot(with: nil) { image, _ in
                if let tiff = image?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
                    try? png.write(to: URL(fileURLWithPath: path))
                }
                let close = self.window.standardWindowButton(.closeButton).map { $0.convert($0.bounds, to: nil) } ?? .zero
                print("TASTE_SNAPSHOT buttons centre \(self.window.frame.height - close.midY) from top, left \(close.minX)")
                fflush(stdout)
            }
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if let what = message.body as? String {
            if what == "drag", let event = NSApp.currentEvent, event.type == .leftMouseDown { window.performDrag(with: event) }
            if what == "zoom" { window.zoom(nil) }
            return
        }
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        let repo = (body["repo"] as? String).map { URL(fileURLWithPath: $0) }
        switch type {
        case "open": if let repo { onOpen?(repo) }
        case "reveal": if let repo { NSWorkspace.shared.activateFileViewerSelecting([repo.appendingPathComponent("taste")]) }
        case "choose": onChoose?(body["create"] as? Bool ?? false)
        default: break
        }
    }

    /// Links that leave the dashboard open in the default browser.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = action.request.url, let host = url.host, host != "127.0.0.1", host != "localhost" {
            NSWorkspace.shared.open(url)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { NSWorkspace.shared.open(url) }
        return nil
    }

    /// Closing the window only hides it: the list is there again at once from the Dock or File, Home.
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        window.orderOut(nil)
        return false
    }
}
