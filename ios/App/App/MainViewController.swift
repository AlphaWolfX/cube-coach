import Capacitor
import UIKit
import WebKit

/// The web page, with the app's own cube plugin added.
final class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(CubePlugin())
        // The page's own colour, so nothing white shows before it has loaded or where it's see-through.
        webView?.isOpaque = false
        webView?.backgroundColor = UIColor(red: 11 / 255, green: 12 / 255, blue: 14 / 255, alpha: 1)
        webView?.scrollView.backgroundColor = .clear
    }

    override func webViewConfiguration(for instanceConfiguration: InstanceConfiguration) -> WKWebViewConfiguration {
        let configuration = super.webViewConfiguration(for: instanceConfiguration)
        Self.allowFullFrameRate(configuration.preferences)
        return configuration
    }

    /// iOS holds web pages to 60 frames a second. A setting of WebKit's own turns that off, but it isn't a public one:
    /// if a future iOS drops or renames it, nothing happens here and pages stay at 60.
    private static func allowFullFrameRate(_ preferences: WKPreferences) {
        let list = NSSelectorFromString("_features"), set = NSSelectorFromString("_setEnabled:forFeature:"), key = NSSelectorFromString("key")
        guard WKPreferences.responds(to: list), preferences.responds(to: set),
              let features = WKPreferences.perform(list)?.takeUnretainedValue() as? [NSObject],
              let feature = features.first(where: {
                  $0.responds(to: key) && $0.perform(key)?.takeUnretainedValue() as? String == "PreferPageRenderingUpdatesNear60FPSEnabled"
              }) else {
            NSLog("This iOS has no setting for pages at 120 frames a second")
            return
        }
        typealias Set = @convention(c) (NSObject, Selector, Bool, NSObject) -> Void
        unsafeBitCast(preferences.method(for: set), to: Set.self)(preferences, set, false, feature)
    }
}
