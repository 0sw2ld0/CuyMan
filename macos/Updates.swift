import AppKit
import Sparkle
import WebKit

@MainActor
final class Updates: NSObject, WKScriptMessageHandlerWithReply, SPUUpdaterDelegate {
    private lazy var controller = SPUStandardUpdaterController(
        startingUpdater: false, updaterDelegate: self, userDriverDelegate: nil
    )
    private var started = false
    private(set) var restarting = false

    func start() {
        guard !started else { return }
        started = true
        controller.startUpdater()
        let updater = controller.updater
        if updater.automaticallyChecksForUpdates {
            updater.checkForUpdatesInBackground()
        }
    }

    @objc func check(_ sender: Any?) {
        guard started, controller.updater.canCheckForUpdates else { return }
        controller.checkForUpdates(sender)
    }

    func updaterWillRelaunchApplication(_ updater: SPUUpdater) {
        restarting = true
    }

    // La página solo puede pedir una consulta o cambiar la preferencia.
    // El origen de las descargas y la clave de verificación están en la app firmada.
    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor (Any?, String?) -> Void) {
        let frame = message.frameInfo
        let origin = frame.securityOrigin
        guard started, frame.isMainFrame, origin.protocol == "http", origin.host == "127.0.0.1",
              origin.port == 4177, frame.request.url?.path == "/",
              let action = message.body as? String else {
            replyHandler(nil, localized("Solicitud de actualización no disponible.", "Update request not available."))
            return
        }
        let updater = controller.updater
        switch action {
        case "check":
            guard updater.canCheckForUpdates else {
                replyHandler(nil, localized("Ya hay una comprobación o instalación en curso.", "A check or installation is already in progress."))
                return
            }
            check(nil)
        case "enable", "disable":
            updater.automaticallyChecksForUpdates = action == "enable"
        case "status": break
        default:
            replyHandler(nil, localized("Opción desconocida.", "Unknown option."))
            return
        }
        replyHandler(updater.automaticallyChecksForUpdates, nil)
    }
}
