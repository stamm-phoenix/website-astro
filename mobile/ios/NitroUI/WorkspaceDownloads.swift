import Foundation
import UIKit
import WebKit

// Let WebKit stream the original authenticated response or blob. No cookie copying or JS bridge.
final class WorkspaceDownloads: NSObject, WKDownloadDelegate {
  weak var owner: WorkspaceController?
  private var pending: [WKDownload: TemporaryFile] = [:]
  private var ready: [TemporaryFile] = []

  func download(
    _ download: WKDownload, decidedPolicyForHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest
  ) async -> WKDownload.RedirectPolicy {
    WorkspaceURLs.allowsDownload(request.url) ? .allow : .cancel
  }

  func download(
    _ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String
  ) async -> URL? {
    guard WorkspaceURLs.allowsDownload(response.url),
          ((response as? HTTPURLResponse)?.statusCode ?? 200) < 400,
          let file = try? TemporaryFile(name: suggestedFilename) else {
      owner?.showFailure("Die Datei konnte nicht geladen werden.")
      return nil
    }
    pending[download] = file
    return file.url
  }

  func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
    pending.removeValue(forKey: download)
    owner?.showFailure("Die Datei konnte nicht geladen werden.")
  }

  func downloadDidFinish(_ download: WKDownload) {
    guard let file = pending.removeValue(forKey: download) else { return }
    ready.append(file)
    shareNext()
  }

  func shareNext() {
    guard !ready.isEmpty, let owner, owner.viewIfLoaded?.window != nil,
          owner.navigationController?.topViewController === owner,
          owner.presentedViewController == nil else { return }
    let file = ready.removeFirst()
    let sheet = UIActivityViewController(activityItems: [file.url], applicationActivities: nil)
    sheet.popoverPresentationController?.barButtonItem = owner.navigationItem.rightBarButtonItem
    sheet.completionWithItemsHandler = { [weak self, file] _, _, _, _ in
      // Retain the temporary directory until the receiving app finishes reading.
      withExtendedLifetime(file) {}
      Task { @MainActor in self?.shareNext() }
    }
    owner.present(sheet, animated: true)
  }
}

private final class TemporaryFile {
  let directory: URL
  let url: URL

  init(name: String) throws {
    let candidate = (name as NSString).lastPathComponent
    let valid = !candidate.isEmpty && !candidate.hasPrefix(".") &&
      !candidate.contains("/") && !candidate.contains("\\") &&
      candidate.rangeOfCharacter(from: .controlCharacters) == nil
    directory = FileManager.default.temporaryDirectory.appendingPathComponent(
      UUID().uuidString, isDirectory: true
    )
    url = directory.appendingPathComponent(valid ? candidate : "Download", isDirectory: false)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
  }

  deinit {
    try? FileManager.default.removeItem(at: directory)
  }
}
