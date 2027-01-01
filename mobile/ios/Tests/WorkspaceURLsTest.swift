import Foundation

@main
struct WorkspaceURLsTest {
  @MainActor static func main() {
    let entry = "phoenix-leitende://app/leitendenbereich"
    let staff = "https://www.stamm-phoenix.de/leitendenbereich"
    for suffix in ["", "/aufgaben", "/aktionen/fahrten", "/nikolaus-dispo"] {
      precondition(WorkspaceURLs.entry(URL(string: entry + suffix)!)?.absoluteString == staff + suffix)
    }
    for value in [
      "phoenix-leitende://app/logout", "phoenix-leitende://app.evil.example/leitendenbereich",
      "phoenix-leitende://user@app/leitendenbereich", "phoenix-leitende://app:80/leitendenbereich",
      "https://app/leitendenbereich", entry + "-app", entry + "?id=42", entry + "#delete",
      entry + "/../logout", entry + "/%2e%2e/logout", entry + "/a%2fb", entry + "//admin",
    ] {
      precondition(WorkspaceURLs.entry(URL(string: value)!) == nil, value)
    }

    for value in [staff, staff + "/protokolle/protokoll?id=1", "https://login.microsoftonline.com/tenant",
                  "https://www.stamm-phoenix.de/.auth/login/aad/callback?code=example"] {
      let url = URL(string: value)!
      precondition(WorkspaceURLs.allows(url, subframe: false), value)
      precondition(!WorkspaceURLs.external(url), value)
    }
    for value in [
      "http://www.stamm-phoenix.de", "https://www.stamm-phoenix.de:444",
      "https://www.stamm-phoenix.de.evil.example/", "https://www.stamm-phoenix.de@evil.example/",
      "https://login.microsoftonline.com.evil.example/", "blob:https://evil.example/id",
      "blob:https://www.stamm-phoenix.de.evil.example/id", "file:///tmp/local", "javascript:void(0)",
    ] {
      let url = URL(string: value)!
      precondition(!WorkspaceURLs.allows(url, subframe: false), value)
      precondition(!WorkspaceURLs.allowsDownload(url), value)
    }
    let file = URL(string: "https://stammphoenix.sharepoint.com/download")!
    precondition(WorkspaceURLs.allows(file, subframe: true))
    precondition(!WorkspaceURLs.allows(file, subframe: false))
    precondition(WorkspaceURLs.allowsDownload(file))
    precondition(WorkspaceURLs.allowsDownload(URL(string: "blob:https://www.stamm-phoenix.de/id")))
    precondition(!WorkspaceURLs.allowsDownload(URL(string: "https://login.microsoftonline.com/")))
    precondition(!WorkspaceURLs.external(URL(string: "https://www.stamm-phoenix.de./leitendenbereich")!))
    precondition(WorkspaceURLs.external(URL(string: "mailto:example@example.com")!))
    precondition(WorkspaceURLs.external(URL(string: "https://example.com")!))
    precondition(!WorkspaceURLs.external(URL(string: "phoenix-leitende://app/logout")!))
    print("Workspace URL checks passed")
  }
}
