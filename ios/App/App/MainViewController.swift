import Capacitor
import UIKit

/// The web page, with the app's own cube plugin added.
final class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(CubePlugin())
        // The page's own colour, so nothing white shows before it has loaded or where it's see-through.
        webView?.isOpaque = false
        webView?.backgroundColor = UIColor(red: 11 / 255, green: 12 / 255, blue: 14 / 255, alpha: 1)
        webView?.scrollView.backgroundColor = .clear
    }
}
