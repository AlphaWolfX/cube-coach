import Capacitor
import ImageIO
import UIKit
import UniformTypeIdentifiers
import simd

/// The page's side of the native cube. src/view3d/native/index.ts is the only caller.
///
/// For each cube the page makes an empty scrolling box, which iOS shows as a scroll view inside the web view. The cube
/// goes into that box, so it scrolls, moves, fades and gets covered together with the page, in the same frame.
@objc(CubePlugin)
final class CubePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "CubePlugin"
    let jsName = "Cube"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "place", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "send", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stats", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "picture", returnType: CAPPluginReturnPromise),
    ]

    private enum Problem: Error, LocalizedError {
        case noPlace, badPicture
        var errorDescription: String? {
            switch self {
            case .noPlace: return "The page's box for the cube wasn't found"
            case .badPicture: return "The picture couldn't be made"
            }
        }
    }

    private struct Box {
        let across, down: CGFloat
        let size: CGSize
    }

    // Getting the graphics chip ready takes a moment, so nothing waits for it on the main thread. It starts with the first
    // cube, not with the app: whatever goes wrong here must never keep the app from opening.
    private let starting = DispatchQueue(label: "cube.start", qos: .userInitiated)
    private let drawing = DispatchQueue(label: "cube.pictures", qos: .userInitiated)
    private var renderer: Result<CubeRenderer, Error>?
    private var pictures: CubeRenderer.Workspace?

    // Only used on the main thread.
    private var views: [Int: CubeView] = [:]
    private var boxes: [Int: Box] = [:]
    /// The page these cubes are on. Another page starts without any.
    private var page = 0.0

    /// The one renderer. Only called on the starting queue, which makes it the first time.
    private func ready() -> Result<CubeRenderer, Error> {
        if let renderer { return renderer }
        let made: Result<CubeRenderer, Error> = Result {
            guard let device = MTLCreateSystemDefaultDevice() else { throw CubeRenderer.Problem.noMetal }
            guard let library = device.makeDefaultLibrary() else { throw CubeRenderer.Problem.missing("shaders") }
            guard let mesh = Bundle.main.url(forResource: "cube", withExtension: "mesh") else { throw CubeRenderer.Problem.missing("cube.mesh") }
            return try CubeRenderer(device: device, library: library, mesh: Data(contentsOf: mesh))
        }
        renderer = made
        return made
    }

    /// Runs on the main thread, in the order the page asked, with this call's cube.
    private func withView(_ call: CAPPluginCall, _ then: @escaping (Int, CubeView) throws -> Void) {
        starting.async { [self] in
            let renderer = ready()
            DispatchQueue.main.async { [self] in
                do {
                    guard let id = call.getInt("id") else { return call.reject("Which cube?") }
                    turnTo(call.getDouble("page") ?? 0)
                    let view: CubeView
                    if let known = views[id] {
                        view = known
                    } else {
                        view = try CubeView(renderer.get())
                        view.lostPlace = { [weak self] in self?.look(for: id, until: Date() + 1) }
                        views[id] = view
                    }
                    try then(id, view)
                } catch {
                    call.reject(error.localizedDescription)
                }
            }
        }
    }

    private func turnTo(_ newest: Double) {
        guard newest != page else { return }
        page = newest
        views.values.forEach { $0.stop() }
        views = [:]
        boxes = [:]
    }

    // MARK: Place

    /// Puts a cube into its box on the page: the one whose contents stick out this far.
    @objc func place(_ call: CAPPluginCall) {
        withView(call) { [self] id, _ in
            func number(_ key: String) -> CGFloat { CGFloat(call.getDouble(key) ?? 0) }
            boxes[id] = Box(across: number("across"), down: number("down"), size: CGSize(width: number("width"), height: number("height")))
            look(for: id, until: Date() + 2) { found in
                if found { return call.resolve() }
                #if DEBUG
                if let page = webView { Self.list(page) }
                #endif
                call.reject(Problem.noPlace.localizedDescription)
            }
        }
    }

    #if DEBUG
    /// What the page consists of, for finding out why a cube has no place.
    private static func list(_ view: UIView, _ depth: Int = 0) {
        let contents = (view as? UIScrollView).map { " contents \($0.contentSize)" } ?? ""
        print("cube-page", String(repeating: " ", count: depth), type(of: view), view.frame, contents)
        for child in view.subviews { list(child, depth + 1) }
    }
    #endif

    /// WebKit makes the box a moment after the page does, and may make it again later.
    private func look(for id: Int, until end: Date, _ done: ((Bool) -> Void)? = nil) {
        guard let view = views[id], let box = boxes[id], let page = webView else {
            done?(false)
            return
        }
        let slot = CubeView.slot(in: page, across: box.across, down: box.down)
        if let slot { view.move(into: slot) }
        // A new size, too, reaches iOS a moment after the page has it.
        if let size = slot?.bounds.size, abs(size.width - box.size.width) < 1, abs(size.height - box.size.height) < 1 {
            done?(true)
        } else if Date() < end {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.008) { [weak self] in self?.look(for: id, until: end, done) }
        } else {
            done?(slot != nil)
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        starting.async { [self] in
            DispatchQueue.main.async { [self] in
                turnTo(call.getDouble("page") ?? 0)
                let id = call.getInt("id") ?? 0
                views.removeValue(forKey: id)?.stop()
                boxes[id] = nil
                call.resolve()
            }
        }
    }

    // MARK: What the cube does

    /// Several steps at once, such as ["turn", "R", 1], so that they all show in the same frame.
    @objc func send(_ call: CAPPluginCall) {
        withView(call) { _, view in
            view.change { motion in
                for step in call.getArray("steps") ?? [] {
                    if let step = step as? [Any] { Self.perform(step, on: &motion) }
                }
            }
            call.resolve()
        }
    }

    private static func perform(_ step: [Any], on motion: inout CubeMotion) {
        func number(_ i: Int) -> Double { step.indices.contains(i) ? (step[i] as? NSNumber)?.doubleValue ?? 0 : 0 }
        func face(_ i: Int) -> Character { step.indices.contains(i) ? (step[i] as? String)?.first ?? " " : " " }
        switch step.first as? String {
        case "show": if let state = (step.last as? String).flatMap(CubeState.init) { motion.show(state) }
        case "turn": motion.turn(face(1), quarters: Int(number(2)))
        case "setTurn": motion.place(face(1), progress: number(2))
        case "hold": motion.hold(simd_quatf(ix: Float(number(1)), iy: Float(number(2)), iz: Float(number(3)), r: Float(number(4))))
        case "setHold": if let q = CubePose.held(up: face(1), front: face(2)) { motion.setHold(q) }
        case "camera": if number(1) > 4, number(2) > 0 { motion.look(from: CubeCamera(distance: Float(number(1)), field: Float(number(2)))) }
        case "highlight": motion.highlight(step.last as? [String])
        default: break
        }
    }

    // MARK: Numbers and pictures

    @objc func stats(_ call: CAPPluginCall) {
        withView(call) { _, view in
            var all: [String: Any] = view.meter.report()
            all["width"] = view.pixels
            all["height"] = view.pixels
            all["thermalState"] = ["nominal", "fair", "serious", "critical"][ProcessInfo.processInfo.thermalState.rawValue]
            call.resolve(all)
        }
    }

    /// A still picture for a list, drawn just like the live cube.
    @objc func picture(_ call: CAPPluginCall) {
        starting.async { [self] in
            let made = ready()
            drawing.async { [self] in
                do {
                    let renderer = try made.get()
                    let work = try pictures ?? renderer.makeWorkspace()
                    pictures = work
                    var motion = CubeMotion()
                    for step in call.getArray("steps") ?? [] {
                        if let step = step as? [Any] { Self.perform(step, on: &motion) }
                    }
                    motion.settle()
                    let image = try renderer.picture(motion.pose, size: min(max(call.getInt("size") ?? 288, 16), 2048), in: work)
                    let png = NSMutableData()
                    guard let out = CGImageDestinationCreateWithData(png, UTType.png.identifier as CFString, 1, nil) else { throw Problem.badPicture }
                    CGImageDestinationAddImage(out, image, nil)
                    guard CGImageDestinationFinalize(out) else { throw Problem.badPicture }
                    call.resolve(["data": png.base64EncodedString()])
                } catch {
                    call.reject(error.localizedDescription)
                }
            }
        }
    }
}
