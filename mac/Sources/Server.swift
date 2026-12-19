import Foundation

/// One `taste serve` process for one project. Reports the canvas URL once the server prints it.
final class Server {
    private let process = Process()
    private let input = Pipe()
    private var buffer = Data()
    private var reported = false

    /// Where node and the Taste CLI live. Written into Info.plist when the app is built.
    static var node: String {
        let built = Bundle.main.object(forInfoDictionaryKey: "TasteNode") as? String ?? ""
        return ([built, "/opt/homebrew/bin/node", "/usr/local/bin/node"].first { FileManager.default.isExecutableFile(atPath: $0) }) ?? built
    }

    static var cli: String {
        Bundle.main.object(forInfoDictionaryKey: "TasteCLI") as? String ?? ""
    }

    func start(project: URL, done: @escaping (Result<URL, Failure>) -> Void) {
        let finish: (Result<URL, Failure>) -> Void = { [weak self] result in
            DispatchQueue.main.async {
                guard let self, !self.reported else { return }
                self.reported = true
                done(result)
            }
        }
        guard FileManager.default.fileExists(atPath: Server.cli) else {
            return finish(.failure(Failure("Taste cannot find its command-line tool at \(Server.cli). Build the app again from the Taste folder: npm run mac")))
        }
        let output = Pipe()
        let errors = Pipe()
        process.executableURL = URL(fileURLWithPath: Server.node)
        process.arguments = [Server.cli, "serve", "--project", project.path, "--port", "0", "--exit-with-parent"]
        process.currentDirectoryURL = project
        process.standardInput = input
        process.standardOutput = output
        process.standardError = errors
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + (env["PATH"] ?? "/usr/bin:/bin")
        process.environment = env

        output.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard let self, !data.isEmpty else { return }
            self.buffer.append(data)
            let text = String(decoding: self.buffer, as: UTF8.self)
            for line in text.split(separator: "\n") where line.hasPrefix("TASTE_URL ") {
                if let url = URL(string: String(line.dropFirst("TASTE_URL ".count)).trimmingCharacters(in: .whitespaces)) {
                    finish(.success(url))
                }
            }
        }
        process.terminationHandler = { _ in
            let said = String(decoding: errors.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            finish(.failure(Failure(said.isEmpty ? "The canvas server stopped before it was ready." : said)))
        }
        do {
            try process.run()
        } catch {
            finish(.failure(Failure("Taste could not start node at \(Server.node): \(error.localizedDescription)")))
        }
    }

    /// Closing stdin tells the server to shut down cleanly; terminate covers the case where it does not.
    func stop() {
        try? input.fileHandleForWriting.close()
        if process.isRunning { process.terminate() }
    }
}

struct Failure: Error {
    let message: String
    init(_ message: String) { self.message = message }
}
