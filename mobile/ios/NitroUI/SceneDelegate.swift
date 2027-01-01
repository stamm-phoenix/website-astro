import Foundation
import NitroUIRuntime
import UIKit

final class SceneDelegate: NitroUISceneDelegate {
  private var pendingWorkspace: URL?

  override func scene(
    _ scene: UIScene, willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    super.scene(scene, willConnectTo: session, options: connectionOptions)
    pendingWorkspace = connectionOptions.urlContexts.compactMap { WorkspaceURLs.entry($0.url) }.first
  }

  override func sceneDidBecomeActive(_ scene: UIScene) {
    super.sceneDidBecomeActive(scene)
    presentWorkspace()
  }

  override func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
    super.scene(scene, openURLContexts: contexts)
    guard let url = contexts.compactMap({ WorkspaceURLs.entry($0.url) }).first else { return }
    pendingWorkspace = url
    if scene.activationState == .foregroundActive { presentWorkspace() }
  }

  private func presentWorkspace() {
    guard let destination = pendingWorkspace, let root = window?.rootViewController else { return }
    pendingWorkspace = nil
    // A second URL must never replace a form, a permission dialog or a pending upload.
    guard root.presentedViewController == nil else { return }
    let workspace = WorkspaceController(start: destination)
    let navigation = UINavigationController(rootViewController: workspace)
    navigation.modalPresentationStyle = .fullScreen
    root.present(navigation, animated: true)
  }
}
