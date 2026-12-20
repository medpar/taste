import Foundation

/// The canvas server of one project (the one that already runs for it, or a `taste serve` process of its own),
/// or the dashboard of your designs. Reports the URL once it is known.
final class Server {
    private var process: Process?
    private let input = Pipe()
    private var outputPipe: Pipe?
    private var errorsPipe: Pipe?
    private let lock = NSLock()
    private var buffer = Data()
    private var errBuffer = Data()
    private var reported = false

    /// Where the command-line tool lists the canvases that are running now.
    private static var registry: URL {
        let home = ProcessInfo.processInfo.environment["TASTE_HOME"] ?? NSHomeDirectory() + "/.taste"
        return URL(fileURLWithPath: home).appendingPathComponent("servers.json")
    }

    /// The canvas that already runs for this project, if one does. `taste open` starts one before it opens the app,
    /// so the app has nothing to read from the project folder itself.
    static func running(project: URL, done: @escaping (URL?) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async {
            let wanted = [project.appendingPathComponent("taste"), project].map { $0.resolvingSymlinksInPath().path }
            guard let data = try? Data(contentsOf: registry),
                  let all = try? JSONSerialization.jsonObject(with: data) as? [String: [String: Any]],
                  let (root, entry) = all.first(where: { wanted.contains(URL(fileURLWithPath: $0.key).resolvingSymlinksInPath().path) }),
                  let port = entry["port"] as? Int, let pid = entry["pid"] as? Int, pid > 0, kill(pid_t(pid), 0) == 0,
                  let url = URL(string: "http://127.0.0.1:\(port)")
            else {
                DispatchQueue.main.async { done(nil) }
                return
            }
            var request = URLRequest(url: url.appendingPathComponent("api/ping"))
            request.timeoutInterval = 1.5
            URLSession.shared.dataTask(with: request) { data, _, _ in
                let body = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
                DispatchQueue.main.async { done(body?["root"] as? String == root ? url : nil) }
            }.resume()
        }
    }

    /// The node the app runs Taste with: the one a release carries in Contents/Helpers, or for a build from source
    /// the one it was built with (written into Info.plist), then Homebrew's.
    static var node: String {
        let carried = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/node").path
        let built = Bundle.main.object(forInfoDictionaryKey: "TasteNode") as? String ?? ""
        return ([carried, built, "/opt/homebrew/bin/node", "/usr/local/bin/node"].first { !$0.isEmpty && FileManager.default.isExecutableFile(atPath: $0) }) ?? built
    }

    /// The copy inside the app, or the one in the folder the app was built from when the app carries none.
    static var cli: String {
        if let inside = Bundle.main.resourceURL?.appendingPathComponent("taste/bin/taste.js").path, FileManager.default.fileExists(atPath: inside) {
            return inside
        }
        return Bundle.main.object(forInfoDictionaryKey: "TasteCLI") as? String ?? ""
    }

    /// Answers once, on the main queue.
    private func once(_ done: @escaping (Result<URL, Failure>) -> Void) -> (Result<URL, Failure>) -> Void {
        return { [weak self] result in
            DispatchQueue.main.async {
                guard let self, !self.reported else { return }
                self.reported = true
                done(result)
            }
        }
    }

    func start(project: URL, checkExisting: Bool = true, done: @escaping (Result<URL, Failure>) -> Void) {
        let finish = once(done)
        if !checkExisting {
            launch(["serve", "--project", project.path, "--port", "0", "--exit-with-parent"], in: project, finish: finish)
            return
        }
        Server.running(project: project) { [weak self] url in
            if let url { return finish(.success(url)) }
            self?.launch(["serve", "--project", project.path, "--port", "0", "--exit-with-parent"], in: project, finish: finish)
        }
    }

    /// The dashboard. `seed` lists projects the app opened before Taste kept a list of them.
    func startHome(seed: [String], done: @escaping (Result<URL, Failure>) -> Void) {
        launch(["home", "--no-open", "--port", "0", "--exit-with-parent"] + seed.flatMap { ["--add", $0] }, in: URL(fileURLWithPath: NSHomeDirectory()), finish: once(done))
    }

    /// Runs a short command of the CLI off the main thread, such as `init`, and answers on the main queue.
    static func runAsync(_ arguments: [String], in folder: URL, done: @escaping (Result<String, Failure>) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async {
            let result = run(arguments, in: folder)
            DispatchQueue.main.async { done(result) }
        }
    }

    /// Runs a short command of the CLI, such as `init`, and answers with what it printed.
    static func run(_ arguments: [String], in folder: URL) -> Result<String, Failure> {
        let process = Process()
        let output = Pipe()
        process.executableURL = URL(fileURLWithPath: node)
        process.arguments = [cli] + arguments
        process.currentDirectoryURL = folder
        process.standardOutput = output
        process.standardError = output
        do {
            try process.run()
        } catch {
            return .failure(Failure("Taste could not start node at \(node): \(error.localizedDescription)"))
        }
        let said = String(decoding: output.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        process.waitUntilExit()
        return process.terminationStatus == 0 ? .success(said) : .failure(Failure(said))
    }

    private func launch(_ arguments: [String], in folder: URL, finish: @escaping (Result<URL, Failure>) -> Void) {
        guard FileManager.default.fileExists(atPath: Server.cli) else {
            return finish(.failure(Failure("Taste cannot find its command-line tool at \(Server.cli). Build the app again from the Taste folder: npm run mac")))
        }
        guard !Server.node.isEmpty, FileManager.default.isExecutableFile(atPath: Server.node) else {
            return finish(.failure(Failure("Taste cannot find an executable node binary at \(Server.node).")))
        }
        let process = Process()
        self.process = process
        let output = Pipe()
        let errors = Pipe()
        self.outputPipe = output
        self.errorsPipe = errors
        process.executableURL = URL(fileURLWithPath: Server.node)
        process.arguments = [Server.cli] + arguments
        process.currentDirectoryURL = folder
        process.standardInput = input
        process.standardOutput = output
        process.standardError = errors
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + (env["PATH"] ?? "/usr/bin:/bin")
        process.environment = env

        output.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if data.isEmpty {
                handle.readabilityHandler = nil
                return
            }
            guard let self else { return }
            self.lock.lock()
            self.buffer.append(data)
            let text = String(decoding: self.buffer, as: UTF8.self)
            var found: URL?
            for line in text.split(separator: "\n") where line.hasPrefix("TASTE_URL ") {
                if let url = URL(string: String(line.dropFirst("TASTE_URL ".count)).trimmingCharacters(in: .whitespaces)) {
                    found = url
                    break
                }
            }
            if found != nil {
                self.buffer.removeAll(keepingCapacity: false)
                // Keep draining stdout so the child Node process never blocks on a full 64 KB pipe buffer.
                handle.readabilityHandler = { h in
                    if h.availableData.isEmpty { h.readabilityHandler = nil }
                }
            } else if self.buffer.count > 65536 {
                self.buffer.removeFirst(self.buffer.count - 16384)
            }
            self.lock.unlock()
            if let found { finish(.success(found)) }
        }
        errors.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if data.isEmpty {
                handle.readabilityHandler = nil
                return
            }
            guard let self else { return }
            self.lock.lock()
            self.errBuffer.append(data)
            if self.errBuffer.count > 16384 {
                self.errBuffer.removeFirst(self.errBuffer.count - 16384)
            }
            self.lock.unlock()
        }
        process.terminationHandler = { [weak self] _ in
            output.fileHandleForReading.readabilityHandler = nil
            errors.fileHandleForReading.readabilityHandler = nil
            guard let self else { return }
            self.lock.lock()
            let said = String(decoding: self.errBuffer, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            self.lock.unlock()
            finish(.failure(Failure(said.isEmpty ? "Taste stopped before it was ready." : said)))
        }
        do {
            try process.run()
        } catch {
            output.fileHandleForReading.readabilityHandler = nil
            errors.fileHandleForReading.readabilityHandler = nil
            finish(.failure(Failure("Taste could not start node at \(Server.node): \(error.localizedDescription)")))
        }
    }

    /// Closing stdin tells a server of our own to shut down cleanly; terminate covers the case where it does not.
    /// A canvas somebody else started is left alone: it stops by itself once no window shows it.
    func stop() {
        outputPipe?.fileHandleForReading.readabilityHandler = nil
        errorsPipe?.fileHandleForReading.readabilityHandler = nil
        try? outputPipe?.fileHandleForReading.close()
        try? errorsPipe?.fileHandleForReading.close()
        outputPipe = nil
        errorsPipe = nil
        guard let process else { return }
        try? input.fileHandleForWriting.close()
        if process.isRunning { process.terminate() }
    }
}

struct Failure: Error {
    let message: String
    init(_ message: String) { self.message = message }
}
