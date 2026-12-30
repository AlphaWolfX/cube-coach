import AVFoundation
import Capacitor
import UIKit
import WebKit

/// The web page, on the page's own dark background and as smooth as the screen can be.
final class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        // Until the page is drawn, an opaque web view is white. This way its own background shows, from capacitor.config.ts.
        webView?.isOpaque = false
        bridge?.registerPluginInstance(SpeechPlugin())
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

/// Reads lines aloud with the most natural English voice on the phone. A web page is only offered the plain ones,
/// not those that can be downloaded in Settings. src/cues/speaker.ts is the other side of it.
@objc(SpeechPlugin)
final class SpeechPlugin: CAPPlugin, CAPBridgedPlugin, AVSpeechSynthesizerDelegate {
    let identifier = "SpeechPlugin"
    let jsName = "Speech"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "say", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "voice", returnType: CAPPluginReturnPromise)
    ]

    private let synthesizer = AVSpeechSynthesizer()
    // Both are only touched on the main thread.
    /// The best voice there is. Looking through all of them takes a moment, so it isn't done for every line.
    private var chosen: AVSpeechSynthesisVoice?
    /// What's being said, and who waits for the end of it.
    private var current: (utterance: AVSpeechUtterance, call: CAPPluginCall)?

    override func load() {
        synthesizer.delegate = self
        // Music only gets quieter for a moment, instead of stopping.
        synthesizer.usesApplicationAudioSession = false
        choose()
        // Another one may have been downloaded meanwhile.
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in self?.choose() }
    }

    /// Says `words` instead of whatever is being said. Answers once it's over, with whether all of it was said.
    @objc func say(_ call: CAPPluginCall) {
        guard let words = call.getString("words"), !words.isEmpty else { return call.reject("Nothing to say") }
        DispatchQueue.main.async {
            self.end(said: false)
            let utterance = AVSpeechUtterance(string: words)
            utterance.voice = self.chosen ?? AVSpeechSynthesisVoice(language: "en-US")
            self.current = (utterance, call)
            self.synthesizer.speak(utterance)
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.end(said: false)
            call.resolve()
        }
    }

    /// The voice it would use now, and whether it's one of the natural ones.
    @objc func voice(_ call: CAPPluginCall) {
        choose { voice in call.resolve(["name": voice?.name ?? "", "natural": (voice?.quality ?? .default) != .default]) }
    }

    private func choose(then: ((AVSpeechSynthesisVoice?) -> Void)? = nil) {
        DispatchQueue.global(qos: .userInitiated).async {
            let voice = Self.best()
            DispatchQueue.main.async {
                self.chosen = voice
                then?(voice)
            }
        }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        DispatchQueue.main.async {
            if self.current?.utterance === utterance { self.end(said: true) }
        }
    }

    private func end(said: Bool) {
        let call = current?.call
        current = nil
        if !said, synthesizer.isSpeaking { synthesizer.stopSpeaking(at: .immediate) }
        call?.resolve(["said": said])
    }

    /// The best quality first, then the phone's own kind of English, then American. Without a downloaded one it's the phone's usual voice.
    private static func best() -> AVSpeechSynthesisVoice? {
        let own = AVSpeechSynthesisVoice.currentLanguageCode()
        let language = own.hasPrefix("en") ? own : "en-US"
        let natural = AVSpeechSynthesisVoice.speechVoices().filter { voice in
            guard voice.language.hasPrefix("en"), voice.quality != .default else { return false }
            if #available(iOS 17.0, *) { return !voice.voiceTraits.contains(.isNoveltyVoice) }
            return true
        }
        func rank(_ voice: AVSpeechSynthesisVoice) -> Int {
            voice.quality.rawValue * 10 + (voice.language == language ? 2 : voice.language == "en-US" ? 1 : 0)
        }
        return natural.max { rank($0) < rank($1) } ?? AVSpeechSynthesisVoice(language: language)
    }
}
