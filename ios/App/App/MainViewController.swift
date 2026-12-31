import AVFoundation
import Capacitor
import Speech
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

/// Speaks and listens. The voice is the most natural English one on the phone, or the one they chose: a web page is only
/// offered the plain ones, not those that can be downloaded in Settings. Siri's voices aren't for apps, not even when one is
/// chosen there: Apple says so in "Create a seamless speech experience in your apps" (WWDC20). It listens here rather than
/// through the web page because WebKit's microphone always cancels echoes, and on iOS 27.0 everything the phone plays crackles
/// while something does that (bugs.webkit.org/326286). src/cues/speaker.ts is the other side of it.
@objc(SpeechPlugin)
final class SpeechPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "SpeechPlugin"
    let jsName = "Speech"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "say", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "prepare", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "voices", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deafen", returnType: CAPPluginReturnPromise)
    ]

    private let sound = Sound()
    private lazy var reader = Reader(sound: sound)
    private lazy var listener = Listener(sound: sound) { [weak self] event, data in
        DispatchQueue.main.async { self?.notifyListeners(event, data: data) }
    }
    /// The best one first. Looking through all of them takes a moment, so it isn't done for every line. Only touched on the main thread.
    private var known: [AVSpeechSynthesisVoice]?

    override func load() {
        // Both are made here, and not by whichever thread happens to come first.
        _ = (reader, listener)
        look()
        // Another one may have been downloaded meanwhile. Newer phones tell when it's there, which can be long after they've come back.
        observe(UIApplication.willEnterForegroundNotification) { plugin, _ in
            plugin.reader.tryAgain()
            plugin.look()
        }
        if #available(iOS 17.0, *) {
            observe(AVSpeechSynthesizer.availableVoicesDidChangeNotification) { plugin, _ in
                plugin.look { plugin.notifyListeners("voices", data: [:]) }
            }
        }
        observe(UIApplication.didEnterBackgroundNotification) { plugin, _ in
            plugin.reader.drop()
            plugin.listener.stop()
        }
        // A phone call, for example.
        observe(AVAudioSession.interruptionNotification) { plugin, about in
            guard about[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.began.rawValue else { return }
            plugin.reader.drop()
            plugin.listener.fail()
        }
        // After that, nothing that was made before makes a sound.
        observe(AVAudioSession.mediaServicesWereResetNotification) { plugin, _ in
            plugin.reader.setUp()
            plugin.listener.fail()
            plugin.look()
        }
    }

    private func observe(_ name: Notification.Name, then: @escaping (SpeechPlugin, [AnyHashable: Any]) -> Void) {
        NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] notification in
            if let self { then(self, notification.userInfo ?? [:]) }
        }
    }

    /// Says `words` instead of whatever is being said, with the voice that has the id `voice`, or the best one if there's none.
    /// Answers once it's over, with whether all of it was `said`, the `way` it was, and the milliseconds of `wait` before it.
    @objc func say(_ call: CAPPluginCall) {
        guard let words = call.getString("words"), !words.isEmpty else { return call.reject("Nothing to say") }
        DispatchQueue.main.async {
            // Right after the app has opened it's still looking for them.
            guard self.known != nil else { return self.look { self.say(call) } }
            self.reader.say(Reader.Line(words, voice: self.voice(for: call), isDirect: call.getBool("direct") ?? false, call: call))
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.reader.cut()
            call.resolve()
        }
    }

    /// Works out how `lines` sound with that voice, so that they can begin at once later. The first one also loads the voice, which takes the longest.
    @objc func prepare(_ call: CAPPluginCall) {
        let lines = (call.getArray("lines") ?? []).compactMap { $0 as? String }
        DispatchQueue.main.async {
            guard self.known != nil else { return self.look { self.prepare(call) } }
            for line in lines { self.reader.prepare(line, voice: self.voice(for: call)) }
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

    /// Turns the microphone on, and asks for it the first time. From then on, "heard" tells what may have been said: the best
    /// guess first, again and again while it goes on. Another `part` means that the text began anew. "deaf" says that it ended
    /// by itself. Both carry the `id` given here. It doesn't hear the app's own voice.
    @objc func listen(_ call: CAPPluginCall) {
        listener.start(id: call.getInt("id") ?? 0, language: call.getString("language") ?? "en-US") { problem in
            if let problem { call.reject("It can't listen: \(problem)", problem) } else { call.resolve() }
        }
    }

    @objc func deafen(_ call: CAPPluginCall) {
        listener.stop { call.resolve() }
    }

    private func voice(for call: CAPPluginCall) -> AVSpeechSynthesisVoice? {
        let wanted = call.getString("voice")
        return known?.first { $0.identifier == wanted } ?? known?.first ?? AVSpeechSynthesisVoice(language: "en-US")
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

/// How the phone's sound is set up, for the voice and the microphone together, so that neither changes it under the other's hands.
/// Changing it can take a while, so it's done on a queue of its own.
private final class Sound {
    let queue = DispatchQueue(label: "sound", qos: .userInitiated)
    let feed = Feed()
    /// The microphone is on. Set this on `queue`, then `apply`.
    var isListening = false
    /// A line is being said.
    private var isTalking = false
    /// It's set up for the voice. That lasts a bit longer than a line: turning sound off and on between two of them can click.
    private var isForVoice = false
    private var talks = 0
    private var changes: [() -> Void] = []

    /// Tells on the main thread whether it's ready. `isElsewhere`: iOS plays this one by itself.
    func startTalking(isElsewhere: Bool, then: @escaping (Bool) -> Void) {
        queue.async {
            self.talks += 1
            self.isTalking = true
            self.feed.isMuted = true
            self.isForVoice = !isElsewhere
            let isReady = self.apply()
            DispatchQueue.main.async { then(isReady) }
        }
    }

    func stopTalking() {
        queue.async {
            self.isTalking = false
            let changes = self.changes, talks = self.talks
            self.changes = []
            changes.forEach { $0() }
            // What's still in the air isn't for the microphone.
            self.queue.asyncAfter(deadline: .now() + 0.25) { if self.talks == talks { self.feed.isMuted = false } }
            self.queue.asyncAfter(deadline: .now() + 1.5) {
                guard self.talks == talks, self.isForVoice else { return }
                self.isForVoice = false
                self.apply()
            }
        }
    }

    /// Not in the middle of a line, where it could be heard. Call it on `queue`.
    func whenQuiet(_ change: @escaping () -> Void) {
        if isTalking { changes.append(change) } else { change() }
    }

    /// Call it on `queue`. True if the phone agrees.
    @discardableResult
    func apply() -> Bool {
        let session = AVAudioSession.sharedInstance()
        do {
            guard isListening || isForVoice else {
                // Music gets as loud as it was.
                try session.setActive(false, options: .notifyOthersOnDeactivation)
                return true
            }
            // Music only gets quieter for a moment, instead of stopping. With the microphone on, that's only asked for if there is any.
            let isQuieter = isForVoice && (!isListening || session.isOtherAudioPlaying)
            var options: AVAudioSession.CategoryOptions = isQuieter ? .duckOthers : .mixWithOthers
            // Not the modes for calls: they cancel echoes. Headphones keep playing at full quality, and the phone itself listens.
            if isListening { options.formUnion([.defaultToSpeaker, .allowBluetoothA2DP]) }
            let category: AVAudioSession.Category = isListening ? .playAndRecord : .playback
            if session.category != category || session.mode != .default || !session.categoryOptions.isSuperset(of: options)
                || session.categoryOptions.contains(.duckOthers) != isQuieter {
                try session.setCategory(category, mode: .default, options: options)
                // Larger pieces than usual, so that a busy phone doesn't come too late with the next one.
                try? session.setPreferredIOBufferDuration(0.04)
                // Otherwise nothing vibrates while the microphone is on.
                try? session.setAllowHapticsAndSystemSoundsDuringRecording(true)
            }
            try session.setActive(true)
            return true
        } catch {
            NSLog("The phone's sound couldn't be set up: \(error)")
            return false
        }
    }
}

/// Says one line at a time. Each sentence is turned into sound before any of it is heard. `speak` works it out while it's
/// heard, and whenever that's late, which the best voices can be on a busy phone, it crackles. So that's only for when this
/// gives nothing. Everything here is on the main thread.
private final class Reader: NSObject, AVAudioPlayerDelegate, AVSpeechSynthesizerDelegate {
    final class Line {
        let voice: AVSpeechSynthesisVoice?
        /// iOS is to speak it by itself.
        let isDirect: Bool
        let call: CAPPluginCall
        /// While one is heard, the next is worked out. So a long line doesn't begin any later than a short one.
        let sentences: [String]
        var at = 0
        /// Only if iOS speaks it by itself.
        var utterance: AVSpeechUtterance?
        let askedAt = Date()
        var wait = 0

        init(_ words: String, voice: AVSpeechSynthesisVoice?, isDirect: Bool, call: CAPPluginCall) {
            self.voice = voice
            self.isDirect = isDirect
            self.call = call
            sentences = Reader.sentences(in: words)
        }

        func answer(_ said: Bool) { call.resolve(["said": said, "way": utterance == nil ? "rendered" : "direct", "wait": wait]) }
        func begins() { if wait == 0 { wait = Int(Date().timeIntervalSince(askedAt) * 1_000) } }
    }

    private static let pause = 0.3
    /// Whoever waits longer than this for a line hears it the other way.
    private static let patience = 4.0
    private let sound: Sound
    private let renderer = Renderer()
    private var synthesizer = AVSpeechSynthesizer()
    private var player: AVAudioPlayer?
    private var take: Take?
    /// What's being said.
    private var current: Line?
    /// What was cut off, and is still at its last word.
    private var ending: Line?
    /// What's said right after that.
    private var next: Line?

    init(sound: Sound) {
        self.sound = sound
        super.init()
        setUp()
    }

    func setUp() {
        drop()
        renderer.setUp()
        synthesizer = AVSpeechSynthesizer()
        synthesizer.delegate = self
        // It then takes care of music by itself.
        synthesizer.usesApplicationAudioSession = false
    }

    func tryAgain() { renderer.tryAgain() }

    func prepare(_ words: String, voice: AVSpeechSynthesisVoice?) {
        for sentence in Self.sentences(in: words) { renderer.render(sentence, with: voice, isUrgent: false) }
    }

    func say(_ line: Line) {
        cut()
        next = line
        goOn()
    }

    /// Ends what's being said at the end of a word, or as close to that as can be told. Cut off in the middle of one, it sounds broken.
    func cut() {
        next?.answer(false)
        next = nil
        guard let line = current else { return }
        current = nil
        ending = line
        line.answer(false)
        if line.utterance != nil {
            guard synthesizer.stopSpeaking(at: .word) else { return over(line, said: false) }
            // It doesn't always tell, for example if the line hadn't really begun.
            after(1) {
                guard self.ending === line else { return }
                self.synthesizer.stopSpeaking(at: .immediate)
                self.over(line, said: false)
            }
        } else if let player, let take, player.isPlaying {
            after(take.lull(after: player.currentTime)) {
                player.setVolume(0, fadeDuration: 0.04)
                self.after(0.06) { self.over(line, said: false) }
            }
        } else {
            over(line, said: false)
        }
    }

    /// Silence, at once.
    func drop() {
        next?.answer(false)
        next = nil
        guard let line = current ?? ending else { return }
        synthesizer.stopSpeaking(at: .immediate)
        over(line, said: false)
    }

    private func goOn() {
        guard current == nil, ending == nil, let line = next else { return }
        next = nil
        current = line
        guard !line.isDirect, renderer.isUseful else { return speak(line) }
        for sentence in line.sentences { renderer.render(sentence, with: line.voice, isUrgent: true) }
        sound.startTalking(isElsewhere: false) { isReady in
            guard self.current === line else { return }
            if isReady { self.play(line) } else { self.speak(line) }
        }
    }

    private func play(_ line: Line) {
        let at = line.at
        after(Self.patience) {
            if self.current === line, line.at == at, line.utterance == nil, self.player == nil { self.speak(line) }
        }
        renderer.render(line.sentences[at], with: line.voice, isUrgent: true) { take in
            guard self.current === line, line.utterance == nil else { return }
            guard let take, let player = try? AVAudioPlayer(data: take.data, fileTypeHint: AVFileType.wav.rawValue) else { return self.speak(line) }
            player.delegate = self
            guard player.play() else { return self.speak(line) }
            line.begins()
            self.player = player
            self.take = take
            // It doesn't tell when the headphones it played on are gone, for example.
            self.after(player.duration + 1) { self.finished(player) }
        }
    }

    private func finished(_ player: AVAudioPlayer) {
        guard self.player === player else { return }
        self.player = nil
        guard let line = current else { return }
        line.at += 1
        guard line.at < line.sentences.count else { return over(line, said: true) }
        after(Self.pause) { if self.current === line { self.play(line) } }
    }

    /// What's left of it, by iOS itself.
    private func speak(_ line: Line) {
        let utterance = AVSpeechUtterance(string: line.sentences[line.at...].joined(separator: " "))
        utterance.voice = line.voice
        line.utterance = utterance
        sound.startTalking(isElsewhere: true) { _ in
            guard self.current === line else { return }
            self.synthesizer.speak(utterance)
        }
    }

    private func over(_ line: Line, said: Bool) {
        guard current === line || ending === line else { return }
        if current === line { line.answer(said) }
        current = nil
        ending = nil
        player?.stop()
        player = nil
        sound.stopTalking()
        goOn()
    }

    private func after(_ seconds: TimeInterval, _ act: @escaping () -> Void) {
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: act)
    }

    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        DispatchQueue.main.async { self.finished(player) }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didStart utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { if let line = self.line(of: utterance) { line.begins() } }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { if let line = self.line(of: utterance) { self.over(line, said: true) } }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { if let line = self.line(of: utterance) { self.over(line, said: false) } }
    }

    private func line(of utterance: AVSpeechUtterance) -> Line? {
        [current, ending].compactMap { $0 }.first { $0.utterance === utterance }
    }

    private static func sentences(in words: String) -> [String] {
        var sentences: [String] = []
        words.enumerateSubstrings(in: words.startIndex..., options: .bySentences) { sentence, _, _, _ in
            let sentence = sentence?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if !sentence.isEmpty { sentences.append(sentence) }
        }
        return sentences.isEmpty ? [words] : sentences
    }
}

/// A sentence as finished sound, in the shape of a WAV file.
private final class Take {
    let data: Data
    private let samples: [Int16]
    private let rate: Double

    /// Nil if it's silent, or if this can't be a voice.
    init?(_ sound: [Float], rate: Double) {
        // Numbers this large, or that aren't any, were meant in another way than the phone says.
        guard (8_000...96_000).contains(rate), sound.allSatisfy({ $0.magnitude <= 2 }) else { return nil }
        guard let first = sound.firstIndex(where: { $0.magnitude > 0.003 }), let last = sound.lastIndex(where: { $0.magnitude > 0.003 }) else { return nil }
        // Without the silence around it, it begins sooner. The ends stay soft.
        let heard = sound[max(0, first - Int(rate * 0.02))...min(sound.count - 1, last + Int(rate * 0.05))]
        let loudest = heard.reduce(0) { max($0, $1.magnitude) }
        let scale = 32_767 * min(1, 0.98 / loudest)
        let samples = heard.map { Int16($0 * scale) }
        self.samples = samples
        self.rate = rate

        var data = Data()
        func add<T: FixedWidthInteger>(_ value: T) { withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) } }
        let size = UInt32(samples.count * 2)
        data.append(contentsOf: Array("RIFF".utf8))
        add(size + 36)
        data.append(contentsOf: Array("WAVEfmt ".utf8))
        add(UInt32(16))
        add(UInt16(1)) // Plain numbers,
        add(UInt16(1)) // one channel.
        add(UInt32(rate))
        add(UInt32(rate) * 2)
        add(UInt16(2))
        add(UInt16(16))
        data.append(contentsOf: Array("data".utf8))
        add(size)
        // iPhones store numbers the way the file does.
        samples.withUnsafeBytes { data.append(contentsOf: $0) }
        self.data = data
    }

    /// Seconds from `time` until it's quiet for a moment, which mostly is between two words. If it never is, the quietest moment soon.
    func lull(after time: TimeInterval) -> TimeInterval {
        let step = Int(rate / 100), from = max(0, Int(time * rate)), end = min(samples.count - step, from + Int(rate * 0.8))
        guard from < end else { return 0 }
        // How loud each hundredth of a second is.
        let loudness: [Int] = stride(from: from, to: end, by: step).map { (start: Int) -> Int in
            var sum = 0
            for sample in samples[start..<(start + step)] { sum += Int(sample.magnitude) }
            return sum / step
        }
        var quiet = 0
        for (index, level) in loudness.enumerated() {
            quiet = level < 330 ? quiet + 1 : 0
            if quiet == 5 { return Double(index - 3) / 100 }
        }
        let soon = loudness.prefix(40)
        guard let quietest = soon.indices.min(by: { soon[$0] < soon[$1] }) else { return 0 }
        return Double(quietest) / 100
    }
}

/// Turns sentences into finished sound, one after the other, and remembers them. Loading a voice can take seconds, in which
/// the thread that asked for it stands still. So that happens on a queue of its own. It's asked, and answers, on the main thread.
private final class Renderer: NSObject, AVSpeechSynthesizerDelegate {
    private final class Job {
        let key: NSString
        let utterance: AVSpeechUtterance
        var isUrgent: Bool
        var waiting: [(Take?) -> Void] = []
        var sound: [Float] = []
        var rate = 0.0
        var lastSign = Date()

        init(key: NSString, utterance: AVSpeechUtterance, isUrgent: Bool) {
            self.key = key
            self.utterance = utterance
            self.isUrgent = isUrgent
        }
    }

    private enum Part { case sound([Float], rate: Double), end, unreadable }

    /// Nothing for this long means that nothing will come.
    private static let patience = 3.0
    private let takes = NSCache<NSString, Take>()
    /// Only touched on the main thread.
    private var fails = 0
    private let queue = DispatchQueue(label: "voice", qos: .userInitiated)
    // These only on the queue.
    private var synthesizer: AVSpeechSynthesizer?
    private var running: Job?
    private var jobs: [Job] = []

    /// It failed twice in a row, so the next line shouldn't wait for it.
    var isUseful: Bool { fails < 2 }

    override init() {
        super.init()
        takes.totalCostLimit = 30_000_000
    }

    func setUp() {
        fails = 0
        queue.async { if let job = self.running { self.giveUp(job) } else { self.synthesizer = nil } }
    }

    func tryAgain() { fails = 0 }

    func render(_ words: String, with voice: AVSpeechSynthesisVoice?, isUrgent: Bool, then: ((Take?) -> Void)? = nil) {
        let key = "\(voice?.identifier ?? "") \(words)" as NSString
        if let take = takes.object(forKey: key) {
            then?(take)
            return
        }
        queue.async {
            // It may have been finished just now.
            if let take = self.takes.object(forKey: key) { return DispatchQueue.main.async { then?(take) } }
            let job: Job
            if let running = self.running, running.key == key {
                job = running
            } else {
                if let index = self.jobs.firstIndex(where: { $0.key == key }) {
                    job = self.jobs.remove(at: index)
                } else {
                    let utterance = AVSpeechUtterance(string: words)
                    utterance.voice = voice
                    job = Job(key: key, utterance: utterance, isUrgent: isUrgent)
                }
                if isUrgent { job.isUrgent = true }
                self.jobs.insert(job, at: job.isUrgent ? self.jobs.firstIndex { !$0.isUrgent } ?? self.jobs.count : self.jobs.count)
            }
            if let then { job.waiting.append(then) }
            self.start()
        }
    }

    private func start() {
        guard running == nil, !jobs.isEmpty else { return }
        let job = jobs.removeFirst()
        running = job
        let synthesizer = self.synthesizer ?? AVSpeechSynthesizer()
        self.synthesizer = synthesizer
        synthesizer.delegate = self
        synthesizer.write(job.utterance) { [weak self] buffer in
            // It may be used again for the next part, so this can't wait.
            let part = Renderer.read(buffer)
            self?.queue.async { self?.add(part, to: job) }
        }
        job.lastSign = Date()
        watch(job)
    }

    private func add(_ part: Part, to job: Job) {
        guard running === job else { return }
        job.lastSign = Date()
        switch part {
        case let .sound(sound, rate):
            guard job.sound.isEmpty || job.rate == rate else { return giveUp(job) }
            job.rate = rate
            job.sound += sound
        case .end: if !job.sound.isEmpty { finish(job, Take(job.sound, rate: job.rate)) }
        case .unreadable: giveUp(job)
        }
    }

    private func finish(_ job: Job, _ take: Take?) {
        guard running === job else { return }
        running = nil
        if let take { takes.setObject(take, forKey: job.key, cost: take.data.count) }
        let waiting = job.waiting
        DispatchQueue.main.async {
            self.fails = take == nil ? self.fails + 1 : 0
            waiting.forEach { $0(take) }
        }
        start()
    }

    private func giveUp(_ job: Job) {
        synthesizer?.delegate = nil
        synthesizer?.stopSpeaking(at: .immediate)
        synthesizer = nil
        finish(job, nil)
    }

    private func watch(_ job: Job) {
        queue.asyncAfter(deadline: .now() + Self.patience) {
            guard self.running === job else { return }
            if Date().timeIntervalSince(job.lastSign) >= Self.patience { self.giveUp(job) } else { self.watch(job) }
        }
    }

    /// Not every voice marks its end with an empty part.
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        queue.asyncAfter(deadline: .now() + 0.2) {
            guard let job = self.running, job.utterance === utterance else { return }
            self.finish(job, Take(job.sound, rate: job.rate))
        }
    }

    /// Reads the numbers as they are: for some voices the format is reported to be described wrongly (developer.apple.com/forums/thread/684419).
    private static func read(_ buffer: AVAudioBuffer) -> Part {
        guard let buffer = buffer as? AVAudioPCMBuffer else { return .unreadable }
        let count = Int(buffer.frameLength)
        guard count > 0 else { return .end }
        let format = buffer.format.streamDescription.pointee, list = buffer.audioBufferList.pointee.mBuffers
        guard let from = list.mData else { return .unreadable }
        let step = max(1, Int(list.mNumberChannels))
        func values<T>(_ type: T.Type, _ value: (T) -> Float) -> Part {
            guard Int(list.mDataByteSize) >= count * step * MemoryLayout<T>.stride else { return .unreadable }
            let numbers = from.assumingMemoryBound(to: type)
            return .sound((0..<count).map { value(numbers[$0 * step]) }, rate: format.mSampleRate)
        }
        switch (format.mFormatFlags & kAudioFormatFlagIsFloat != 0, format.mBitsPerChannel) {
        case (true, 32): return values(Float.self) { $0 }
        case (false, 16): return values(Int16.self) { Float($0) / 32_768 }
        case (false, 32): return values(Int32.self) { Float($0) / 2_147_483_648 }
        default: return .unreadable
        }
    }
}

/// Takes what the microphone hears to where it's understood.
private final class Feed {
    private let lock = NSLock()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var isSilent = false

    /// The app is speaking, and would hear itself.
    var isMuted: Bool {
        get { locked { isSilent } }
        set { locked { isSilent = newValue } }
    }

    func go(to request: SFSpeechAudioBufferRecognitionRequest?) {
        locked {
            self.request?.endAudio()
            self.request = request
        }
    }

    func take(_ buffer: AVAudioPCMBuffer) {
        locked {
            if isSilent {
                for part in UnsafeMutableAudioBufferListPointer(buffer.mutableAudioBufferList) {
                    if let data = part.mData { memset(data, 0, Int(part.mDataByteSize)) }
                }
            }
            request?.append(buffer)
        }
    }

    private func locked<T>(_ act: () -> T) -> T {
        lock.lock()
        defer { lock.unlock() }
        return act()
    }
}

/// The microphone, and what it hears as text. Wherever the phone can work that out by itself, nothing leaves it.
/// Everything here is on the queue for sound.
private final class Listener {
    private let sound: Sound
    private let tell: (String, [String: Any]) -> Void
    /// Who asked for it last. Nil once nobody wants it.
    private var id: Int?
    private var engine: AVAudioEngine?
    private var changes: NSObjectProtocol?
    private var restarts = 0
    private var recognizer: SFSpeechRecognizer?
    private var task: SFSpeechRecognitionTask?
    private var part = 0
    private var run = 0

    init(sound: Sound, tell: @escaping (String, [String: Any]) -> Void) {
        self.sound = sound
        self.tell = tell
    }

    /// Tells what's wrong, in the words of the Web Speech API, or nil once it's on.
    func start(id: Int, language: String, then: @escaping (String?) -> Void) {
        sound.queue.async {
            self.end()
            self.id = id
            SFSpeechRecognizer.requestAuthorization { status in
                guard status == .authorized else { return then("service-not-allowed") }
                AVAudioSession.sharedInstance().requestRecordPermission { isAllowed in
                    guard isAllowed else { return then("not-allowed") }
                    self.sound.queue.async {
                        self.sound.whenQuiet {
                            guard self.id == id else { return then("aborted") }
                            let problem = self.turnOn(language)
                            if problem != nil { self.end() }
                            then(problem)
                        }
                    }
                }
            }
        }
    }

    func stop(then: (() -> Void)? = nil) {
        sound.queue.async {
            self.end()
            then?()
        }
    }

    /// It ended, though nobody wanted that.
    func fail() {
        sound.queue.async { self.giveUp() }
    }

    private func giveUp() {
        guard let id else { return }
        let wasOn = engine != nil
        end()
        if wasOn { tell("deaf", ["id": id]) }
    }

    private func end() {
        id = nil
        run += 1
        turnOffMicrophone()
        sound.feed.go(to: nil)
        task?.cancel()
        task = nil
        recognizer = nil
        guard sound.isListening else { return }
        sound.isListening = false
        sound.whenQuiet { self.sound.apply() }
    }

    private func turnOn(_ language: String) -> String? {
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: language)) else { return "language-not-supported" }
        guard recognizer.isAvailable else { return "network" }
        self.recognizer = recognizer
        restarts = 0
        sound.isListening = true
        guard sound.apply(), turnOnMicrophone() else { return "audio-capture" }
        understand()
        return nil
    }

    private func turnOnMicrophone() -> Bool {
        turnOffMicrophone()
        // A new one each time: it keeps to how the phone's sound was set up when it was made.
        let engine = AVAudioEngine(), feed = sound.feed
        guard AVAudioSession.sharedInstance().isInputAvailable else { return false }
        let format = engine.inputNode.outputFormat(forBus: 0)
        // Without a microphone the next step would end the app.
        guard format.sampleRate > 0, format.channelCount > 0 else { return false }
        engine.inputNode.installTap(onBus: 0, bufferSize: 4_096, format: format) { buffer, _ in feed.take(buffer) }
        engine.prepare()
        do {
            try engine.start()
        } catch {
            NSLog("The microphone couldn't be turned on: \(error)")
            engine.inputNode.removeTap(onBus: 0)
            return false
        }
        self.engine = engine
        // It stops whenever headphones come or go.
        changes = NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { [weak self, weak engine] _ in
            self?.sound.queue.async {
                guard let self, let engine, self.engine === engine, !engine.isRunning else { return }
                self.restarts += 1
                if self.restarts > 20 || !self.turnOnMicrophone() { self.giveUp() }
            }
        }
        return true
    }

    private func turnOffMicrophone() {
        if let changes { NotificationCenter.default.removeObserver(changes) }
        changes = nil
        engine?.inputNode.removeTap(onBus: 0)
        engine?.stop()
        engine = nil
    }

    /// The phone ends this by itself after a while. The microphone stays on for the next one.
    private func understand() {
        guard let recognizer, let id else { return }
        run += 1
        part += 1
        let run = self.run, begunAt = Date()
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition
        request.contextualStrings = ["help", "hint"]
        sound.feed.go(to: request)
        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            self?.sound.queue.async {
                guard let self, self.run == run else { return }
                if let result {
                    self.tell("heard", ["id": id, "part": self.part, "guesses": result.transcriptions.prefix(4).map { $0.formattedString }])
                    // After a pause, the text begins anew on some versions of iOS.
                    if result.speechRecognitionMetadata != nil { self.part += 1 }
                }
                guard error != nil || result?.isFinal == true else { return }
                // One that ends at once never really began.
                if Date().timeIntervalSince(begunAt) > 1 { self.understand() } else { self.giveUp() }
            }
        }
    }
}
