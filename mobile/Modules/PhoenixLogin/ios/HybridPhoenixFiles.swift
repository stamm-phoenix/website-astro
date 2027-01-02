internal import CoreGraphics
internal import Foundation
internal import ImageIO
internal import NitroModules
internal import PhotosUI
internal import UIKit
internal import UniformTypeIdentifiers

final class HybridPhoenixFiles: HybridPhoenixFilesSpec {
  func pickImage() throws -> any Promise<String> {
    Promise_swift__String.async { @MainActor in
      try await PhoenixFilesPicker.pickImage()
    }
  }

  func pickFile() throws -> any Promise<String> {
    Promise_swift__String.async { @MainActor in
      try await PhoenixFilesPicker.pickFile()
    }
  }

  func saveFile(name: String, mime: String, base64: String) throws -> any Promise<Bool> {
    Promise_bool.async { @MainActor in
      try await PhoenixFilesPicker.saveFile(name: name, base64: base64)
    }
  }
}

private enum PhoenixFilesError: LocalizedError {
  case unavailable
  case invalidFile
  case unreadablePhoto
  case unreadableDocument
  case documentTooLarge
  case saveFailed

  var errorDescription: String? {
    switch self {
    case .unavailable: return "Die Dateiauswahl ist gerade nicht verfügbar."
    case .invalidFile: return "Die Dateidaten sind ungültig."
    case .unreadablePhoto: return "Das Foto konnte nicht geladen werden."
    case .unreadableDocument: return "Die Datei konnte nicht geladen werden."
    case .documentTooLarge: return "Die Datei ist größer als 10 MB."
    case .saveFailed: return "Die Datei konnte nicht gespeichert werden."
    }
  }
}

@MainActor
private final class PhoenixFilesPicker: NSObject, PHPickerViewControllerDelegate,
  UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate
{
  private static var inUse = false
  private var photoResult: CheckedContinuation<String, any Error>?
  private var documentResult: CheckedContinuation<String, any Error>?
  private var exportResult: CheckedContinuation<Bool, Never>?

  static func pickImage() async throws -> String {
    let presenter = try availablePresenter()
    inUse = true
    defer { inUse = false }

    var configuration = PHPickerConfiguration()
    configuration.filter = .images
    configuration.selectionLimit = 1
    configuration.preferredAssetRepresentationMode = .current
    let picker = PHPickerViewController(configuration: configuration)
    let delegate = PhoenixFilesPicker()
    defer { withExtendedLifetime(delegate) {} }
    return try await withCheckedThrowingContinuation { result in
      delegate.photoResult = result
      picker.delegate = delegate
      picker.presentationController?.delegate = delegate
      presenter.present(picker, animated: true)
    }
  }

  static func pickFile() async throws -> String {
    let presenter = try availablePresenter()
    inUse = true
    defer { inUse = false }

    let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.item], asCopy: false)
    let delegate = PhoenixFilesPicker()
    defer { withExtendedLifetime(delegate) {} }
    return try await withCheckedThrowingContinuation { result in
      delegate.documentResult = result
      picker.delegate = delegate
      picker.presentationController?.delegate = delegate
      presenter.present(picker, animated: true)
    }
  }

  static func saveFile(name: String, base64: String) async throws -> Bool {
    _ = try availablePresenter()
    inUse = true
    defer { inUse = false }

    let file: URL = try await withCheckedThrowingContinuation { result in
      DispatchQueue.global(qos: .userInitiated).async {
        result.resume(with: Result { try prepareExport(name: name, base64: base64) })
      }
    }
    defer { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }

    let presenter = try Self.presenter()
    let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
    let delegate = PhoenixFilesPicker()
    defer { withExtendedLifetime(delegate) {} }
    return await withCheckedContinuation { result in
      delegate.exportResult = result
      picker.delegate = delegate
      picker.presentationController?.delegate = delegate
      presenter.present(picker, animated: true)
    }
  }

  private static func availablePresenter() throws -> UIViewController {
    guard !inUse else { throw PhoenixFilesError.unavailable }
    return try presenter()
  }

  private static func presenter() throws -> UIViewController {
    let root = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .filter { $0.activationState == .foregroundActive }
      .compactMap(\.keyWindow)
      .first?.rootViewController
    guard let root, root.presentedViewController == nil, root.viewIfLoaded?.window != nil else {
      throw PhoenixFilesError.unavailable
    }
    return root
  }

  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    guard let result = photoResult else { return }
    photoResult = nil
    guard let provider = results.first?.itemProvider else {
      picker.dismiss(animated: true) { result.resume(returning: "") }
      return
    }
    guard let imageType = provider.registeredTypeIdentifiers.first(where: {
      UTType($0)?.conforms(to: .image) == true
    }) else {
      picker.dismiss(animated: true) { result.resume(throwing: PhoenixFilesError.unreadablePhoto) }
      return
    }
    picker.dismiss(animated: true) {
      provider.loadFileRepresentation(forTypeIdentifier: imageType) { url, _ in
        // The provider owns the temporary file and removes it when this callback returns.
        guard let url else {
          result.resume(throwing: PhoenixFilesError.unreadablePhoto)
          return
        }
        result.resume(with: Result { try encodePhoto(from: url) })
      }
    }
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    guard let result = documentResult else {
      finishExport(!urls.isEmpty)
      return
    }
    documentResult = nil
    guard let url = urls.first else {
      result.resume(returning: "")
      return
    }
    DispatchQueue.global(qos: .userInitiated).async {
      result.resume(with: Result { try encodeDocument(from: url) })
    }
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    cancelDocument()
    finishExport(false)
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    let result = photoResult
    photoResult = nil
    result?.resume(returning: "")
    cancelDocument()
    finishExport(false)
  }

  private func cancelDocument() {
    let result = documentResult
    documentResult = nil
    result?.resume(returning: "")
  }

  private func finishExport(_ saved: Bool) {
    let result = exportResult
    exportResult = nil
    result?.resume(returning: saved)
  }
}

private struct PickedDocument: Encodable {
  let fileName: String
  let base64: String
}

private func encodeDocument(from url: URL) throws -> String {
  let accessGranted = url.startAccessingSecurityScopedResource()
  defer { if accessGranted { url.stopAccessingSecurityScopedResource() } }

  var coordinationError: NSError?
  var result: Result<String, any Error>?
  NSFileCoordinator().coordinate(readingItemAt: url, options: [], error: &coordinationError) { file in
    result = Result {
      let handle = try FileHandle(forReadingFrom: file)
      defer { try? handle.close() }
      let limit = 10 * 1024 * 1024
      var bytes = Data()
      while let chunk = try handle.read(upToCount: 64 * 1024), !chunk.isEmpty {
        guard bytes.count + chunk.count <= limit else { throw PhoenixFilesError.documentTooLarge }
        bytes.append(chunk)
      }
      let document = PickedDocument(fileName: url.lastPathComponent, base64: bytes.base64EncodedString())
      return String(decoding: try JSONEncoder().encode(document), as: UTF8.self)
    }
  }
  guard coordinationError == nil, let result else { throw PhoenixFilesError.unreadableDocument }
  do {
    return try result.get()
  } catch PhoenixFilesError.documentTooLarge {
    throw PhoenixFilesError.documentTooLarge
  } catch {
    throw PhoenixFilesError.unreadableDocument
  }
}

private func prepareExport(name: String, base64: String) throws -> URL {
  guard !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
    name != ".", name != "..", !name.contains("/"), !name.contains("\\"),
    name.rangeOfCharacter(from: .controlCharacters) == nil,
    let bytes = Data(base64Encoded: base64)
  else { throw PhoenixFilesError.invalidFile }

  let directory = FileManager.default.temporaryDirectory.appendingPathComponent(
    UUID().uuidString, isDirectory: true
  )
  let file = directory.appendingPathComponent(name, isDirectory: false)
  do {
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
    try bytes.write(to: file, options: .atomic)
    return file
  } catch {
    try? FileManager.default.removeItem(at: directory)
    throw PhoenixFilesError.saveFailed
  }
}

private func encodePhoto(from url: URL) throws -> String {
  let sourceOptions = [kCGImageSourceShouldCache: false] as CFDictionary
  let thumbnailOptions = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceThumbnailMaxPixelSize: 2000,
    kCGImageSourceShouldCacheImmediately: true,
  ] as CFDictionary
  guard let source = CGImageSourceCreateWithURL(url as CFURL, sourceOptions),
    let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbnailOptions),
    let colorSpace = CGColorSpace(name: CGColorSpace.sRGB),
    let canvas = CGContext(
      data: nil, width: thumbnail.width, height: thumbnail.height, bitsPerComponent: 8,
      bytesPerRow: 0, space: colorSpace, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
    )
  else { throw PhoenixFilesError.unreadablePhoto }

  let bounds = CGRect(x: 0, y: 0, width: thumbnail.width, height: thumbnail.height)
  canvas.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
  canvas.fill(bounds)
  canvas.draw(thumbnail, in: bounds)
  guard let flattened = canvas.makeImage() else { throw PhoenixFilesError.unreadablePhoto }
  let photo = UIImage(cgImage: flattened)
  for quality in [CGFloat(0.85), 0.70, 0.55] {
    if let jpeg = photo.jpegData(compressionQuality: quality), jpeg.count <= 4 * 1024 * 1024 {
      return jpeg.base64EncodedString()
    }
  }
  throw PhoenixFilesError.unreadablePhoto
}
