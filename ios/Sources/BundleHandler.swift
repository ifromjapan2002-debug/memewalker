import UIKit
import WebKit

// A stable origin for IndexedDB and bundled scripts. This is not an HTTP listener.
final class BundleHandler: NSObject, WKURLSchemeHandler {
    static let startPage = URL(string: "meme://app/index.html")!
    private static let mime = [
        "html": "text/html", "css": "text/css", "js": "text/javascript",
        "wasm": "application/wasm", "json": "application/json", "png": "image/png",
        "svg": "image/svg+xml", "task": "application/octet-stream", "txt": "text/plain"
    ]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.scheme == "meme", url.host == "app",
              let root = Bundle.main.resourceURL?.appendingPathComponent("dist", isDirectory: true),
              let path = ResourcePath.relative(url.path), let type = Self.mime[url.pathExtension] else {
            task.didFailWithError(URLError(.badURL))
            return
        }
        let file = root.appendingPathComponent(path).standardizedFileURL.resolvingSymlinksInPath()
        guard file.path.hasPrefix(root.resolvingSymlinksInPath().path + "/"),
              let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        task.didReceive(URLResponse(url: url, mimeType: type, expectedContentLength: data.count,
                                    textEncodingName: type.hasPrefix("text/") ? "utf-8" : nil))
        task.didReceive(data)
        task.didFinish()
    }

    // Resources are synchronous bundle reads. No task is retained after start returns.
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

// WKUserContentController retains its script handlers. Avoid retaining the controller in a cycle.
final class Bridge: NSObject, WKScriptMessageHandler {
    private weak var owner: WalkerController?
    init(_ owner: WalkerController) {
        self.owner = owner
        super.init()
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              message.frameInfo.request.url == BundleHandler.startPage,
              let command = message.body as? [String: Any] else { return }
        owner?.receive(command)
    }
}

extension WalkerController: WKUIDelegate, WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let allowed = action.targetFrame?.isMainFrame == true && action.request.url == BundleHandler.startPage
        decisionHandler(allowed ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard presentedViewController == nil else { completionHandler(); return }
        let alert = UIAlertController(title: "Meme Walker", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "閉じる", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard presentedViewController == nil else { completionHandler(false); return }
        let alert = UIAlertController(title: "Meme Walker", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "キャンセル", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        suspend()
        loadRenderer()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: Error) {
        guard presentedViewController == nil else { return }
        let alert = UIAlertController(title: "画面を読み込めませんでした",
                                      message: error.localizedDescription, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "再試行", style: .default) { [weak self] _ in self?.loadRenderer() })
        present(alert, animated: true)
    }
}
