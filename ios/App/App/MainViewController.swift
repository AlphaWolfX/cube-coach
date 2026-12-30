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

/// Reads lines aloud with the most natural English voice on the phone, or the one they chose. A web page is only offered
/// the plain ones, not those that can be downloaded in Settings. Siri's voices aren't for apps, not even when one is chosen
/// there: Apple says so in "Create a seamless speech experience in your apps" (WWDC20). src/cues/speaker.ts is the other side of it.
@objc(SpeechPlugin)
final class SpeechPlugin: CAPPlugin, CAPBridgedPlugin, AVSpeechSynthesizerDelegate {
    let identifier = "SpeechPlugin"
    let jsName = "Speech"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "say", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "voices", returnType: CAPPluginReturnPromise)
    ]

    /// What to say, and who waits for the end of it.
    private struct Line {
        let utterance: AVSpeechUtterance
        let call: CAPPluginCall
    }

    // All of these are only touched on the main thread.
    private var synthesizer = AVSpeechSynthesizer()
    /// The best one first. Looking through all of them takes a moment, so it isn't done for every line.
    private var known: [AVSpeechSynthesisVoice]?
    /// What's being said.
    private var current: Line?
    /// What was cut off, and is still at its last word.
    private var ending: AVSpeechUtterance?
    /// What's said right after that.
    private var next: Line?

    override func load() {
        setUp()
        look()
        // Another one may have been downloaded meanwhile. Newer phones tell when it's there, which can be long after they've come back.
        observe(UIApplication.willEnterForegroundNotification) { $0.look() }
        if #available(iOS 17.0, *) {
            observe(AVSpeechSynthesizer.availableVoicesDidChangeNotification) { plugin in
                plugin.look { plugin.notifyListeners("voices", data: [:]) }
            }
        }
        // After that, nothing that was made before makes a sound.
        observe(AVAudioSession.mediaServicesWereResetNotification) { plugin in
            plugin.setUp()
            plugin.look()
        }
    }

    private func observe(_ name: Notification.Name, then: @escaping (SpeechPlugin) -> Void) {
        NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
            if let self { then(self) }
        }
    }

    private func setUp() {
        synthesizer = AVSpeechSynthesizer()
        synthesizer.delegate = self
        // Music only gets quieter for a moment, instead of stopping. It also keeps the microphone's settings out of it.
        synthesizer.usesApplicationAudioSession = false
        ending = nil
        if let line = current { over(line.utterance, said: false) }
    }

    /// Says `words` instead of whatever is being said, with the voice that has the id `voice`, or the best one if there's none.
    /// Answers once it's over, with whether all of it was said.
    @objc func say(_ call: CAPPluginCall) {
        guard let words = call.getString("words"), !words.isEmpty else { return call.reject("Nothing to say") }
        let wanted = call.getString("voice")
        DispatchQueue.main.async {
            // Right after the app has opened it's still looking for them.
            guard let known = self.known else { return self.look { self.say(call) } }
            let utterance = AVSpeechUtterance(string: words)
            utterance.voice = known.first { $0.identifier == wanted } ?? known.first ?? AVSpeechSynthesisVoice(language: "en-US")
            self.cut()
            self.next = Line(utterance: utterance, call: call)
            self.goOn()
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.cut()
            call.resolve()
        }
    }

    /// The English voices that apps can use, the best first.
    @objc func voices(_ call: CAPPluginCall) {
        look {
            let list = (self.known ?? []).map { voice -> [String: Any] in
                ["id": voice.identifier, "name": voice.name, "language": voice.language, "grade": Self.grade(voice)]
            }
            call.resolve(["voices": list])
        }
    }

    private func look(then: (() -> Void)? = nil) {
        DispatchQueue.global(qos: .userInitiated).async {
            let known = Self.offered()
            DispatchQueue.main.async {
                self.known = known
                then?()
            }
        }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { self.over(utterance, said: true) }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { self.over(utterance, said: false) }
    }

    /// Ends what's being said after the word it's at. Cut off in the middle of one, it sounds broken.
    private func cut() {
        next?.call.resolve(["said": false])
        next = nil
        guard let line = current else { return }
        current = nil
        line.call.resolve(["said": false])
        ending = line.utterance
        guard synthesizer.stopSpeaking(at: .word) else { return over(line.utterance, said: false) }
        // It doesn't always tell, for example if the line hadn't really begun.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
            guard self.ending === line.utterance else { return }
            self.synthesizer.stopSpeaking(at: .immediate)
            self.over(line.utterance, said: false)
        }
    }

    private func over(_ utterance: AVSpeechUtterance, said: Bool) {
        if ending === utterance { ending = nil }
        if let line = current, line.utterance === utterance {
            current = nil
            line.call.resolve(["said": said])
        }
        goOn()
    }

    private func goOn() {
        guard ending == nil, current == nil, let line = next else { return }
        next = nil
        current = line
        synthesizer.speak(line.utterance)
    }

    /// The best quality first, then what's chosen in the phone's settings, then the phone's own kind of English, then American.
    private static func offered() -> [AVSpeechSynthesisVoice] {
        let own = AVSpeechSynthesisVoice.currentLanguageCode()
        let english = AVSpeechSynthesisVoice.speechVoices().filter { voice in
            // The joke voices and the very robotic ones.
            guard voice.language.hasPrefix("en"), !voice.identifier.contains("eloquence"), !voice.identifier.contains("speech.synthesis.voice") else { return false }
            if #available(iOS 17.0, *) { return !voice.voiceTraits.contains(.isNoveltyVoice) }
            return true
        }
        // For each kind of English. Some versions of iOS 26 are reported to give the usual one here, whatever is chosen.
        let chosen = Set(Set(english.map { $0.language }).compactMap { AVSpeechSynthesisVoice(language: $0)?.identifier })
        func rank(_ voice: AVSpeechSynthesisVoice) -> Int {
            let near = voice.language == own ? 2 : voice.language == "en-US" ? 1 : 0
            return grade(voice) * 10 + (chosen.contains(voice.identifier) ? 4 : 0) + near
        }
        return english.sorted { rank($0) == rank($1) ? $0.name < $1.name : rank($0) > rank($1) }
    }

    /// 3 is premium and 2 enhanced, and both were downloaded. Should iOS not say so of one, its identifier still does.
    private static func grade(_ voice: AVSpeechSynthesisVoice) -> Int {
        let id = voice.identifier
        if id.contains("super-compact") { return 0 }
        return max(voice.quality.rawValue, id.contains("voice.premium") ? 3 : id.contains("voice.enhanced") ? 2 : 1)
    }
}
