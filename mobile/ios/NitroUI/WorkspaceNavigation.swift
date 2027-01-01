import Foundation
import UIKit
import WebKit

extension WorkspaceController: WKNavigationDelegate {
  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction
  ) async -> WKNavigationActionPolicy {
    guard let url = action.request.url else { return .cancel }
    let subframe = action.targetFrame?.isMainFrame == false
    if action.shouldPerformDownload && WorkspaceURLs.allowsDownload(url) {
      return .download
    }
    if WorkspaceURLs.allows(url, subframe: subframe) { return .allow }
    if !subframe && action.navigationType == .linkActivated && WorkspaceURLs.isSite(webView.url)
        && WorkspaceURLs.external(url) {
      if !(await UIApplication.shared.open(url)) {
        showFailure("Für diesen Link ist keine App verfügbar.")
      }
    } else if !subframe {
      showFailure("Diese Adresse kann hier nicht geöffnet werden.")
    }
    return .cancel
  }

  func webView(
    _ webView: WKWebView, decidePolicyFor navigation: WKNavigationResponse
  ) async -> WKNavigationResponsePolicy {
    let response = navigation.response
    guard let url = response.url, WorkspaceURLs.allows(url, subframe: !navigation.isForMainFrame)
    else { return .cancel }
    let http = response as? HTTPURLResponse
    let disposition = http?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased()
    if disposition?.hasPrefix("attachment") == true || !navigation.canShowMIMEType {
      return WorkspaceURLs.allowsDownload(url) ? .download : .cancel
    }
    if navigation.isForMainFrame, let status = http?.statusCode, status >= 500 {
      navigationFailed(url)
      return .cancel
    }
    return .allow
  }

  func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
    download.delegate = downloads
  }

  func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
    download.delegate = downloads
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard let url = webView.url, WorkspaceURLs.isSite(url), url.path == "/abgemeldet",
          start.path != "/abgemeldet" || webView.canGoBack else { return }
    // A signed-out user must not be able to return to a previous account via history or a popup.
    navigationController?.setViewControllers([WorkspaceController(start: url)], animated: false)
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    handle(error)
  }

  func webView(
    _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error
  ) {
    handle(error)
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    navigationFailed(webView.url)
  }

  private func handle(_ error: Error) {
    let failure = error as NSError
    // A navigation interrupted by a download or a policy decision is not a network error.
    if failure.domain == NSURLErrorDomain && failure.code == NSURLErrorCancelled { return }
    if failure.domain == "WebKitErrorDomain" && failure.code == 102 { return }
    navigationFailed(failure.userInfo[NSURLErrorFailingURLErrorKey] as? URL)
  }

  private func navigationFailed(_ url: URL?) {
    // Restart login from the module, never replay a callback URL or a Microsoft form.
    let target: URL
    if let url, WorkspaceURLs.isSite(url), url.path.hasPrefix("/leitendenbereich") {
      target = url
    } else if WorkspaceURLs.isSite(start) && start.path.hasPrefix("/leitendenbereich") {
      target = start
    } else {
      target = URL(string: WorkspaceURLs.origin + "/leitendenbereich")!
    }
    showFailure("Die Seite konnte nicht geladen werden.", retry: target)
  }
}

extension WorkspaceController: WKUIDelegate {
  // WKWebView presents the system camera, photo and file pickers for HTML file inputs.
  func webView(
    _ webView: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin,
    initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType
  ) async -> WKPermissionDecision {
    guard frame.isMainFrame, WorkspaceURLs.isSite(webView.url), origin.protocol == "https",
          origin.host == "www.stamm-phoenix.de", origin.port == 0 || origin.port == 443
    else { return .deny }
    return .prompt
  }

  func webView(
    _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
    for action: WKNavigationAction, windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    guard action.targetFrame == nil, let url = action.request.url,
          WorkspaceURLs.allows(url, subframe: false), navigationController?.topViewController === self
    else { return nil }
    let popup = WorkspaceController(start: url, popup: configuration)
    navigationController?.pushViewController(popup, animated: true)
    return popup.webView
  }

  func webViewDidClose(_ webView: WKWebView) {
    if navigationController?.topViewController === self { finish() }
  }

  func webView(
    _ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable () -> Void
  ) {
    guard frame.isMainFrame, presentedViewController == nil,
          navigationController?.topViewController === self else { completionHandler(); return }
    let alert = UIAlertController(title: frame.securityOrigin.host, message: message, preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
    present(alert, animated: true)
  }

  func webView(
    _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (Bool) -> Void
  ) {
    guard frame.isMainFrame, presentedViewController == nil,
          navigationController?.topViewController === self else { completionHandler(false); return }
    let alert = UIAlertController(title: frame.securityOrigin.host, message: message, preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: "Abbrechen", style: .cancel) { _ in completionHandler(false) })
    alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
    present(alert, animated: true)
  }
}
