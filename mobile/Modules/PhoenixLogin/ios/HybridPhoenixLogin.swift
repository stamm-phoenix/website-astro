internal import Foundation
internal import NitroModules
internal import UIKit
internal import WebKit

final class HybridPhoenixLogin: HybridPhoenixLoginSpec {
  func signIn(url: String, callbackUrl: String) throws -> any Promise<String> {
    guard
      let request = MicrosoftLoginRequest(url: url, callbackUrl: callbackUrl)
    else {
      throw MicrosoftLoginError.invalidRequest
    }
    return Promise_swift__String.async { @MainActor in
      try await MicrosoftLoginPage.present(request)
    }
  }
}

private enum MicrosoftLoginError: Error {
  case invalidRequest
  case unavailable
  case unexpectedNavigation
  case loadingFailed
}

private struct MicrosoftLoginRequest: Sendable {
  static let host = "login.microsoftonline.com"

  let authorize: URL
  let callback: URLComponents

  init?(url: String, callbackUrl: String) {
    guard
      let authorize = URL(string: url),
      Self.isMicrosoft(authorize),
      let callback = URLComponents(string: callbackUrl),
      Self.isHTTPS(callback),
      callback.percentEncodedPath == "/.auth/login/aad/callback",
      callback.query == nil,
      callback.fragment == nil,
      let parameters = URLComponents(url: authorize, resolvingAgainstBaseURL: false)?.queryItems,
      parameters.filter({ $0.name == "redirect_uri" }).map(\.value) == [callbackUrl]
    else { return nil }

    self.authorize = authorize
    self.callback = callback
  }

  private static func isHTTPS(_ url: URLComponents) -> Bool {
    url.scheme == "https" && url.host?.isEmpty == false && url.user == nil
      && url.password == nil && (url.port == nil || url.port == 443)
  }

  static func isMicrosoft(_ url: URL) -> Bool {
    guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return false }
    return isHTTPS(parts) && parts.percentEncodedHost == host
  }

  func isCallback(_ url: URL) -> Bool {
    guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return false }
    return Self.isHTTPS(parts)
      && parts.percentEncodedHost == callback.percentEncodedHost
      && parts.percentEncodedPath == callback.percentEncodedPath
      && (parts.fragment ?? "").isEmpty
  }
}

@MainActor
private final class MicrosoftLoginPage: UIViewController, WKNavigationDelegate {
  private let request: MicrosoftLoginRequest
  private let webView: WKWebView
  private let loading = UIActivityIndicatorView(style: .large)
  private var result: CheckedContinuation<String, any Error>?

  static func present(_ request: MicrosoftLoginRequest) async throws -> String {
    let presenter = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .filter { $0.activationState == .foregroundActive }
      .compactMap(\.keyWindow)
      .first?.rootViewController
    guard let presenter, presenter.presentedViewController == nil else {
      throw MicrosoftLoginError.unavailable
    }

    return try await withCheckedThrowingContinuation { result in
      let page = MicrosoftLoginPage(request: request, result: result)
      let navigation = UINavigationController(rootViewController: page)
      navigation.modalPresentationStyle = .fullScreen
      presenter.present(navigation, animated: true)
    }
  }

  private init(request: MicrosoftLoginRequest, result: CheckedContinuation<String, any Error>) {
    self.request = request
    self.result = result
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .nonPersistent()
    webView = WKWebView(frame: .zero, configuration: configuration)
    super.init(nibName: nil, bundle: nil)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError() }

  override func viewDidLoad() {
    super.viewDidLoad()
    title = MicrosoftLoginRequest.host
    navigationItem.leftBarButtonItem = UIBarButtonItem(
      title: "Abbrechen",
      style: .plain,
      target: self,
      action: #selector(cancel)
    )

    view.backgroundColor = .systemBackground
    webView.navigationDelegate = self
    webView.translatesAutoresizingMaskIntoConstraints = false
    loading.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(webView)
    view.addSubview(loading)
    let safeArea = view.safeAreaLayoutGuide
    NSLayoutConstraint.activate([
      webView.topAnchor.constraint(equalTo: safeArea.topAnchor),
      webView.bottomAnchor.constraint(equalTo: safeArea.bottomAnchor),
      webView.leadingAnchor.constraint(equalTo: safeArea.leadingAnchor),
      webView.trailingAnchor.constraint(equalTo: safeArea.trailingAnchor),
      loading.centerXAnchor.constraint(equalTo: safeArea.centerXAnchor),
      loading.centerYAnchor.constraint(equalTo: safeArea.centerYAnchor)
    ])
    loading.startAnimating()
    webView.load(URLRequest(url: request.authorize))
  }

  @objc private func cancel() {
    finish(.success(""))
  }

  private func finish(_ outcome: Result<String, any Error>) {
    guard let result else { return }
    self.result = nil
    webView.navigationDelegate = nil
    webView.stopLoading()
    dismiss(animated: true) { result.resume(with: outcome) }
  }

  func webView(
    _ webView: WKWebView,
    decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
  ) {
    guard let frame = action.targetFrame, let url = action.request.url else {
      decisionHandler(.cancel)
      return
    }

    if !frame.isMainFrame {
      decisionHandler(url.scheme == "https" || url.absoluteString == "about:blank" ? .allow : .cancel)
    } else if request.isCallback(url) {
      decisionHandler(.cancel)
      finish(.success(url.absoluteString))
    } else if MicrosoftLoginRequest.isMicrosoft(url) {
      decisionHandler(.allow)
    } else {
      decisionHandler(.cancel)
      finish(.failure(MicrosoftLoginError.unexpectedNavigation))
    }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    loading.stopAnimating()
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
    handleLoadFailure(error)
  }

  func webView(
    _ webView: WKWebView,
    didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: any Error
  ) {
    handleLoadFailure(error)
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    finish(.failure(MicrosoftLoginError.loadingFailed))
  }

  private func handleLoadFailure(_ error: any Error) {
    let error = error as NSError
    if error.domain == NSURLErrorDomain && error.code == NSURLErrorCancelled { return }
    finish(.failure(MicrosoftLoginError.loadingFailed))
  }
}
