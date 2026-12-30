import Metal
import QuartzCore
import UIKit

/// One live cube. It sits inside the web page's own layers (see CubePlugin), draws only while something moves,
/// and never touches the page's taps.
final class CubeView: UIView {
    override class var layerClass: AnyClass { CAMetalLayer.self }
    private var metal: CAMetalLayer { layer as! CAMetalLayer }

    private let renderer: CubeRenderer
    private let work: CubeRenderer.Workspace
    private var motion = CubeMotion()
    private var link: CADisplayLink?
    private var isResting = true
    /// The picture on the screen is out of date even if nothing moves.
    private var isStale = true
    let meter = CubeMeter()

    /// The page's layers were rebuilt or the cube's page was hidden, so it needs a new place.
    var lostPlace: (() -> Void)?

    init(_ renderer: CubeRenderer) throws {
        self.renderer = renderer
        work = try renderer.makeWorkspace()
        super.init(frame: .zero)
        isUserInteractionEnabled = false
        isOpaque = false
        metal.isOpaque = false
        metal.device = renderer.device
        metal.pixelFormat = .bgra8Unorm
        metal.colorspace = CGColorSpace(name: CGColorSpace.displayP3)
        metal.framebufferOnly = true
        metal.contentsGravity = .resizeAspect
        let link = CADisplayLink(target: self, selector: #selector(tick))
        // Without a request for 120, iOS stays at 60.
        link.preferredFrameRateRange = CAFrameRateRange(minimum: 80, maximum: 120, preferred: 120)
        link.isPaused = true
        link.add(to: .main, forMode: .common)
        self.link = link
        // iOS may have thrown the picture away while the app was in the background.
        NotificationCenter.default.addObserver(self, selector: #selector(redraw), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    required init?(coder: NSCoder) { nil }

    func change(_ edit: (inout CubeMotion) -> Void) {
        edit(&motion)
        wake()
    }

    /// Stops for good. The display link holds on to the view until then.
    func stop() {
        lostPlace = nil
        link?.invalidate()
        link = nil
        removeFromSuperview()
    }

    // MARK: Place

    /// The scrolling box that the page made for a cube, found by how far its contents stick out.
    static func slot(in view: UIView, across: CGFloat, down: CGFloat) -> UIScrollView? {
        for child in view.subviews {
            if let scroll = child as? UIScrollView, !scroll.bounds.isEmpty,
               abs(scroll.contentSize.width - scroll.bounds.width - across) < 3, abs(scroll.contentSize.height - scroll.bounds.height - down) < 3 {
                return scroll
            }
            if let found = slot(in: child, across: across, down: down) { return found }
        }
        return nil
    }

    func move(into slot: UIScrollView) {
        // The box itself must not swallow a finger that scrolls the page.
        slot.isUserInteractionEnabled = false
        if superview !== slot { slot.addSubview(self) }
        let place = CGRect(origin: .zero, size: slot.bounds.size)
        if frame != place { frame = place }
        // The page may ask for the picture's size right away.
        layoutIfNeeded()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let scale = window?.screen.nativeScale ?? 3
        let size = (min(bounds.width, bounds.height) * scale).rounded()
        guard size > 0, metal.drawableSize.width != size else { return }
        metal.contentsScale = scale
        metal.drawableSize = CGSize(width: size, height: size)
        redraw()
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window == nil {
            link?.isPaused = true
            isResting = true
            lostPlace?()
        } else {
            redraw()
        }
    }

    // MARK: Drawing

    @objc private func redraw() {
        isStale = true
        wake()
    }

    private func wake() {
        if window != nil { link?.isPaused = false }
    }

    @objc private func tick(_ link: CADisplayLink) {
        if isResting { motion.rest(until: link.timestamp) }
        motion.advance(to: link.targetTimestamp)
        let isFollowing = !isResting
        isResting = false
        draw(isFollowing)
        if motion.isStill && !isStale {
            link.isPaused = true
            isResting = true
        }
    }

    private func draw(_ isFollowing: Bool) {
        isStale = true
        guard UIApplication.shared.applicationState != .background, metal.drawableSize.width > 0, let drawable = metal.nextDrawable() else { return }
        #if targetEnvironment(simulator)
        meter.shown(at: CACurrentMediaTime(), isFollowing)
        #else
        drawable.addPresentedHandler { [meter] in meter.shown(at: $0.presentedTime, isFollowing) }
        #endif
        do {
            try renderer.draw(motion.pose, to: drawable.texture, in: work, wideColour: true, present: drawable) { [meter] in meter.took($0) }
            isStale = false
        } catch {
            NSLog("The cube can't be drawn: \(error)")
        }
    }

    var pixels: Int { Int(metal.drawableSize.width) }
}

/// How the last second went. Frames are timed when the screen really showed them.
final class CubeMeter {
    private let lock = NSLock()
    private var frames: [(at: Double, gap: Double)] = []
    private var last = 0.0
    private var taken: [(at: Double, ms: Double)] = []

    /// `isFollowing` is false for the first frame after a rest, which isn't late.
    func shown(at time: Double, _ isFollowing: Bool) {
        // 0 means the frame was never shown.
        guard time > 0 else { return }
        lock.lock()
        defer { lock.unlock() }
        frames.append((time, isFollowing ? time - last : 0))
        last = time
        frames.removeAll { $0.at < time - 1 }
    }

    func took(_ ms: Double) {
        lock.lock()
        defer { lock.unlock() }
        let now = CACurrentMediaTime()
        taken.append((now, ms))
        taken.removeAll { $0.at < now - 1 }
    }

    func report() -> [String: Double] {
        lock.lock()
        defer { lock.unlock() }
        let now = CACurrentMediaTime()
        let recent = frames.filter { $0.at > now - 1 }, times = taken.filter { $0.at > now - 1 }.map(\.ms).sorted()
        return [
            "fps": Double(recent.count),
            "worst": (recent.map(\.gap).max() ?? 0) * 1000,
            "ms": times.isEmpty ? 0 : times.reduce(0, +) / Double(times.count),
            "worstMs": times.last ?? 0,
        ]
    }
}
