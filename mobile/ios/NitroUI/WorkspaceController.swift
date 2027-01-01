import Foundation
import UIKit
import WebKit

final class WorkspaceController: UIViewController {
  let webView: WKWebView
  let start: URL
  let downloads = WorkspaceDownloads()
  private let activity = UIActivityIndicatorView(style: .medium)
  private var observations: [NSKeyValueObservation] = []
  private let isPopup: Bool
  private var initialRequest: URLRequest?

  init(start: URL, popup: WKWebViewConfiguration? = nil) {
    self.start = start
    isPopup = popup != nil
    // WebKit loads a new window itself, including any POST body and the opener's context.
    initialRequest = popup == nil ? URLRequest(url: start) : nil
    webView = WKWebView(frame: .zero, configuration: popup ?? Self.configuration())
    super.init(nibName: nil, bundle: nil)
    webView.navigationDelegate = self
    webView.uiDelegate = self
    downloads.owner = self
  }

  required init?(coder: NSCoder) { fatalError("Use init(start:)") }

  private static func configuration() -> WKWebViewConfiguration {
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .default()
    configuration.allowsInlineMediaPlayback = true
    let suffix = "PhoenixLeitende/1 iOS"
    configuration.applicationNameForUserAgent = [configuration.applicationNameForUserAgent, suffix]
      .compactMap { $0 }.joined(separator: " ")

    // NitroUI's synchronized Xcode group bundles app.css. The login page stays untouched.
    if let file = Bundle.main.url(forResource: "app", withExtension: "css"),
       let css = try? String(contentsOf: file, encoding: .utf8),
       let encoded = try? JSONEncoder().encode(css) {
      let script = """
        (() => {
          if (location.protocol !== 'https:' || location.origin !== '\(WorkspaceURLs.origin)') return;
          const style = document.createElement('style');
          style.textContent = \(String(decoding: encoded, as: UTF8.self));
          const apply = () => { if (!style.isConnected && document.head) document.head.append(style); };
          apply();
          document.addEventListener('astro:after-swap', apply);
          document.addEventListener('astro:page-load', apply);
        })();
        """
      configuration.userContentController.addUserScript(WKUserScript(
        source: script, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient
      ))
    }
    return configuration
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground
    // Standard navigation items use Liquid Glass on iOS 26 and the system bar on older iOS.
    navigationItem.hidesBackButton = true
    navigationItem.rightBarButtonItem = UIBarButtonItem(
      barButtonSystemItem: .close, target: self, action: #selector(close)
    )
    navigationItem.rightBarButtonItem?.accessibilityLabel = "Schließen"
    activity.accessibilityLabel = "Wird geladen"
    webView.allowsLinkPreview = false
    webView.translatesAutoresizingMaskIntoConstraints = false
    webView.scrollView.contentInsetAdjustmentBehavior = .never
    view.addSubview(webView)
    let safe = view.safeAreaLayoutGuide
    NSLayoutConstraint.activate([
      webView.topAnchor.constraint(equalTo: safe.topAnchor),
      webView.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
      webView.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
      webView.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
    ])
    observations = [
      webView.observe(\.url) { [weak self] _, _ in
        Task { @MainActor in self?.updateBar() }
      },
      webView.observe(\.canGoBack) { [weak self] _, _ in
        Task { @MainActor in self?.updateBar() }
      },
      webView.observe(\.isLoading) { [weak self] _, _ in
        Task { @MainActor in self?.updateBar() }
      },
    ]
    updateBar()
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    // An immediate offline failure can only present its retry dialog after the transition.
    if let request = initialRequest {
      initialRequest = nil
      webView.load(request)
    }
    downloads.shareNext()
  }

  private var canReturn: Bool {
    guard let previous = webView.backForwardList.backItem else { return false }
    if WorkspaceURLs.isSite(webView.url) {
      // Do not go back to a used login challenge.
      return WorkspaceURLs.isSite(previous.url) && !previous.url.path.hasPrefix("/.auth/")
    }
    return true
  }

  private func updateBar() {
    title = WorkspaceURLs.isSite(webView.url) || webView.url == nil ? "Leitende" : webView.url?.host
    if webView.isLoading {
      activity.startAnimating()
      navigationItem.titleView = activity
    } else {
      activity.stopAnimating()
      navigationItem.titleView = nil
    }
    if canReturn {
      let back = UIBarButtonItem(
        image: UIImage(systemName: "chevron.backward"), style: .plain,
        target: self, action: #selector(back)
      )
      back.accessibilityLabel = "Zurück"
      navigationItem.leftBarButtonItem = back
    } else {
      navigationItem.leftBarButtonItem = nil
    }
  }

  @objc private func back() {
    if canReturn { webView.goBack() }
  }

  @objc private func close() {
    guard WorkspaceURLs.isSite(webView.url) else { finish(); return }
    // iOS doesn't run the page's beforeunload guard when dismissing a native controller.
    webView.evaluateJavaScript("dispatchEvent(new Event('beforeunload', {cancelable: true}))") {
      [weak self] result, _ in
      guard let self else { return }
      if result as? Bool == false {
        let alert = UIAlertController(
          title: "Änderungen verwerfen?", message: "Deine Änderungen sind noch nicht gespeichert.",
          preferredStyle: .alert
        )
        alert.addAction(UIAlertAction(title: "Weiter bearbeiten", style: .cancel))
        alert.addAction(UIAlertAction(title: "Verwerfen", style: .destructive) { _ in self.finish() })
        self.present(alert, animated: true)
      } else {
        self.finish()
      }
    }
  }

  func finish() {
    if isPopup {
      navigationController?.popViewController(animated: true)
    } else {
      dismiss(animated: true)
    }
  }

  func showFailure(_ message: String, retry: URL? = nil) {
    guard presentedViewController == nil, navigationController?.topViewController === self else { return }
    let alert = UIAlertController(title: message, message: nil, preferredStyle: .alert)
    if let retry {
      alert.addAction(UIAlertAction(title: "Erneut versuchen", style: .default) { [weak self] _ in
        self?.webView.load(URLRequest(url: retry))
      })
    }
    alert.addAction(UIAlertAction(title: "OK", style: .cancel) { [weak self] _ in
      if self?.webView.backForwardList.currentItem == nil { self?.finish() }
    })
    present(alert, animated: true)
  }
}
