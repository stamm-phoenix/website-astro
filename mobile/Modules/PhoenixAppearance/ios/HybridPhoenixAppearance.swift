internal import NitroModules

// iOS follows the system appearance. The style picker is Android-only.
final class HybridPhoenixAppearance: HybridPhoenixAppearanceSpec {
  var floatingTabBarPage: Double?
  func manufacturer() throws -> String { "Apple" }
  func preference() throws -> String { "auto" }
  func setPreference(value: String) throws {}
}
