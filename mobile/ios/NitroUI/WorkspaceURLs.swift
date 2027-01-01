import Foundation

enum WorkspaceURLs {
  static let origin = "https://www.stamm-phoenix.de"
  static let loginHosts: Set<String> = [
    "login.microsoftonline.com", "login.microsoft.com", "login.live.com",
    "account.live.com", "mysignins.microsoft.com",
  ]

  // An incoming custom URL is untrusted, even when NitroUI normally sends it.
  static func entry(_ url: URL) -> URL? {
    let value = url.absoluteString
    let route = #"\Aphoenix-leitende://app/leitendenbereich(?:/[a-z0-9-]+)*\z"#
    guard value.range(of: route, options: .regularExpression) != nil else { return nil }
    return URL(string: origin + url.path)
  }

  static func httpsHost(_ url: URL) -> String? {
    guard url.scheme == "https", url.user == nil, url.password == nil,
          url.port == nil || url.port == 443 else { return nil }
    guard let host = url.host?.lowercased(), !host.isEmpty, !host.hasSuffix(".") else { return nil }
    return host
  }

  static func isSite(_ url: URL?) -> Bool {
    guard let url else { return false }
    return httpsHost(url) == "www.stamm-phoenix.de"
  }

  static func isBlob(_ url: URL) -> Bool {
    url.absoluteString.hasPrefix("blob:\(origin)/")
  }

  static func allows(_ url: URL, subframe: Bool) -> Bool {
    if isBlob(url) || isSite(url) { return true }
    if subframe && ["about:blank", "about:srcdoc"].contains(url.absoluteString) { return true }
    guard let host = httpsHost(url) else { return false }
    if subframe && ["stammphoenix.sharepoint.com", "embed.campflow.de", "on.campflow.de"].contains(host) {
      return true
    }
    return loginHosts.contains(host)
  }

  static func allowsDownload(_ url: URL?) -> Bool {
    guard let url else { return false }
    return isSite(url) || isBlob(url) || httpsHost(url) == "stammphoenix.sharepoint.com"
  }

  static func external(_ url: URL) -> Bool {
    if ["mailto", "tel", "maps"].contains(url.scheme ?? "") { return true }
    guard let host = httpsHost(url) else { return false }
    return !loginHosts.contains(host) && host != "stamm-phoenix.de" && !host.hasSuffix(".stamm-phoenix.de")
  }
}
