// Checks the native cube on a Mac: its rules, its pictures and its speed. Never part of the app.
// Built and run by .github/workflows/native.yml: render <shots.json> <cube.metallib> <cube.mesh> <out folder>
import CoreGraphics
import Foundation
import ImageIO
import Metal
import simd

var failures = 0
func check(_ what: String, _ ok: Bool) {
    print(ok ? "ok  " : "FAIL", what)
    if !ok { failures += 1 }
}

func parse(_ turns: String) -> [(Character, Int)] {
    turns.split(separator: " ").map { ($0.first!, $0.hasSuffix("2") ? 2 : $0.hasSuffix("'") ? 3 : 1) }
}

func save(_ image: CGImage, _ url: URL) {
    let out = CGImageDestinationCreateWithURL(url as CFURL, "public.png" as CFString, 1, nil)!
    CGImageDestinationAddImage(out, image, nil)
    check("saved \(url.lastPathComponent)", CGImageDestinationFinalize(out))
}

func bytes(_ image: CGImage) -> Data { image.dataProvider!.data! as Data }

/// How far apart two pictures are: the largest difference of any colour, out of 255, and how many bytes differ.
func difference(_ a: CGImage, _ b: CGImage) -> (most: Int, count: Int) {
    zip(bytes(a), bytes(b)).reduce(into: (0, 0)) { r, p in
        let d = abs(Int(p.0) - Int(p.1))
        if d > 0 { r = (max(r.0, d), r.1 + 1) }
    }
}

func pose(_ shot: [String: Any], yaw: Float) -> CubePose {
    var motion = CubeMotion()
    for (face, quarters) in parse(shot["turns"] as? String ?? "") { motion.turn(face, quarters: quarters) }
    let hold = (shot["hold"] as? [String])?.map { $0.first! } ?? ["U", "F"]
    let view = simd_quatf(angle: yaw * .pi / 180, axis: [0, 1, 0])
    var q = view * CubePose.held(up: hold[0], front: hold[1])!
    for step in shot["tilt"] as? [[Any]] ?? [] {
        let axis = (step[0] as! [Double]).map(Float.init)
        q = simd_quatf(angle: Float(step[1] as! Double) * .pi / 180, axis: normalize(SIMD3(axis[0], axis[1], axis[2]))) * q
    }
    motion.hold(view.inverse * q)
    motion.settle()
    if let slots = shot["lit"] as? [[Int]], let pieces = shot["litPieces"] as? [String] {
        motion.highlight(slots.map { motion.pose.state.name(slot: SIMD3($0[0], $0[1], $0[2])) } + pieces, atOnce: true)
    }
    if let turn = shot["turn"] as? [Any] { motion.place((turn[0] as! String).first!, progress: (turn[1] as! Double) / 90) }
    motion.settle()
    return motion.pose
}

// MARK: Rules

func checkRules() {
    var state = CubeState.solved
    for (face, quarters) in parse("R2 F' U2 L D2 B' R U' F2 D L2 B") { state.turn(face, quarters: quarters) }
    // Worked out with the app's own cube engine.
    check("turns match the app's", String(state.letters) == "FLLRUUDDURBDRRBULBBBFFFDLRRBUBLDBDURLFLFLLRDUFUURBDDFF")
    check("every slot has its own piece", Set(CubeSlots.all.filter { $0 != [0, 0, 0] }.map { state.name(slot: $0) }).count == 26)

    var m = CubeMotion()
    m.advance(to: 0)
    m.turn("R", quarters: 1)
    m.advance(to: 1)
    m.advance(to: 1.05)
    check("a turn is under way after 50 ms", m.pose.high > 0.8 && m.pose.high < .pi / 2 && !m.isStill)
    m.turn("L", quarters: 3)
    m.advance(to: 1.06)
    m.advance(to: 1.08)
    check("opposite sides turn together", m.pose.high > 0 && m.pose.low < 0)
    m.turn("U", quarters: 1)
    m.advance(to: 1.09)
    m.advance(to: 1.125)
    check("another axis waits, briefly", m.pose.axis == 1 && m.pose.state != .solved)
    for t in stride(from: 1.13, to: 1.5, by: 1 / 120.0) { m.advance(to: t) }
    var end = CubeState.solved
    end.turn("R", quarters: 1); end.turn("L", quarters: 3); end.turn("U", quarters: 1)
    check("and ends in the right state", m.pose.state == end && m.isStill && !m.pose.isTurning && m.pose.whiteTurns == 1)

    m.show(.solved)
    var expected = CubeState.solved
    var t = 2.0
    for i in 0..<150 {
        let face = CubeState.faces[(i * 7 + i / 3) % 6], quarters = i % 3 + 1
        m.turn(face, quarters: quarters)
        expected.turn(face, quarters: quarters)
        for _ in 0..<8 { m.advance(to: t); t += 1 / 120.0 }
    }
    for _ in 0..<60 { m.advance(to: t); t += 1 / 120.0 }
    check("150 turns at 15 a second end in the right state", m.pose.state == expected && m.isStill)

    m.hold(simd_quatf(angle: 1, axis: [0, 1, 0]))
    m.advance(to: t)
    var frames = 0
    while !m.isStill && frames < 500 { t += 1 / 120.0; m.advance(to: t); frames += 1 }
    check("tilting settles and then stops drawing (\(frames) frames)", frames > 10 && frames < 120)
    m.highlight(["FU", "U"])
    for _ in 0..<60 { t += 1 / 120.0; m.advance(to: t) }
    check("highlight blackens the other 24", m.pose.black.count == 24 && m.pose.black["FU"] == nil && m.isStill)
    m.highlight(nil)
    for _ in 0..<60 { t += 1 / 120.0; m.advance(to: t) }
    check("and lets go", m.pose.black.isEmpty && m.isStill)
}

// MARK: Pictures and speed

let arguments = CommandLine.arguments.dropFirst().map { URL(fileURLWithPath: $0) }
guard arguments.count == 4, let device = MTLCreateSystemDefaultDevice() else { fatalError("render shots metallib mesh out") }
print("Drawing on \(device.name). Ray tracing hardware interface: \(device.supportsRaytracing ? "yes" : "no")")
checkRules()

let renderer = try CubeRenderer(device: device, library: device.makeLibrary(URL: arguments[1]), mesh: Data(contentsOf: arguments[2]))
let work = try renderer.makeWorkspace()
// Without the extras that the Blender pictures don't have.
let usual = renderer.studio
renderer.studio.crooked = 0
renderer.studio.frost.relief = 0
renderer.studio.frost.through = 0
let shots = try JSONSerialization.jsonObject(with: Data(contentsOf: arguments[0])) as! [String: [String: Any]]
for (name, shot) in shots.sorted(by: { $0.key < $1.key }) {
    save(try renderer.picture(pose(shot, yaw: renderer.studio.yaw), size: 900, in: work, wideColour: false), arguments[3].appendingPathComponent("\(name).png"))
}

renderer.studio = usual

let scrambled = pose(shots["scrambled"]!, yaw: renderer.studio.yaw)
let first = try renderer.picture(scrambled, size: 900, in: work)
save(try renderer.picture(scrambled, size: 192, in: work), arguments[3].appendingPathComponent("small.png"))
save(first, arguments[3].appendingPathComponent("wide.png"))

// The same moment must look the same however it was reached.
var moving = scrambled
for i in 0..<6 {
    moving.held = simd_quatf(angle: Float(i) * 0.1, axis: normalize([1, 2, 3])) * scrambled.held
    moving.high = Float(i) * 0.2
    _ = try renderer.picture(moving, size: 900, in: work)
}
let again = try renderer.picture(scrambled, size: 900, in: work)
check("a still cube looks exactly like one that was just moving", bytes(first) == bytes(again))
let elsewhere = try renderer.picture(scrambled, size: 900, in: try renderer.makeWorkspace())
check("and like one drawn anywhere else", bytes(first) == bytes(elsewhere))
let careful = try renderer.picture(scrambled, size: 900, in: work, skipClear: false)
let skipped = difference(first, careful)
check("leaving out needless depth lookups can't be seen (at most \(skipped.most)/255 in \(skipped.count) values)", skipped.most <= 2)

/// How fast this Mac's graphics chip is, so that its times say something about the phone's:
/// billions of sums a second, and billions of depth comparisons of four texels.
func measureChip() throws {
    let library = try device.makeLibrary(source: """
    #include <metal_stdlib>
    using namespace metal;
    kernel void sums(device float4 *out [[buffer(0)]], uint i [[thread_position_in_grid]]) {
      float4 a = float4(i) * 1e-9f, b = a + 0.1f, c = a + 0.2f, d = a + 0.3f;
      for (int n = 0; n < 256; n++) { a = fma(a, 0.9f, b); b = fma(b, 0.8f, c); c = fma(c, 0.7f, d); d = fma(d, -0.6f, a); }
      if (a.x + b.y + c.z + d.w == 12345) out[0] = a;
    }
    kernel void lookups(device float *out [[buffer(0)]], depth2d<float> map [[texture(0)]], uint i [[thread_position_in_grid]]) {
      constexpr sampler s(filter::linear, compare_func::less_equal);
      float2 p = float2(i % 1024, i / 1024) / 1024;
      float sum = 0;
      for (int n = 0; n < 64; n++) { sum += map.sample_compare(s, p, 0.5f, level(0)); p = fract(p + float2(0.0107f, 0.0041f)); }
      if (sum == 12345) out[0] = sum;
    }
    """, options: nil)
    let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .depth16Unorm, width: 2560, height: 2304, mipmapped: false)
    d.usage = [.shaderRead, .renderTarget]
    d.storageMode = .private
    let map = device.makeTexture(descriptor: d)!, out = device.makeBuffer(length: 16)!, queue = device.makeCommandQueue()!
    for (name, each) in [("sums", 256.0 * 32), ("lookups", 64)] {
        let pipeline = try device.makeComputePipelineState(function: library.makeFunction(name: name)!)
        var best = Double.infinity
        for _ in 0..<8 {
            let commands = queue.makeCommandBuffer()!, e = commands.makeComputeCommandEncoder()!
            e.setComputePipelineState(pipeline)
            e.setBuffer(out, offset: 0, index: 0)
            e.setTexture(map, index: 0)
            e.dispatchThreads(MTLSize(width: 4 << 20, height: 1, depth: 1), threadsPerThreadgroup: MTLSize(width: 64, height: 1, depth: 1))
            e.endEncoding()
            commands.commit()
            commands.waitUntilCompleted()
            best = min(best, commands.gpuEndTime - commands.gpuStartTime)
        }
        print(String(format: "chip %@: %.1f billion a second", name, Double(4 << 20) * each / best / 1e9))
    }
}

/// Milliseconds on this Mac's graphics chip.
func time(_ what: String, size: Int = 1206, _ change: (inout CubePose, Int) -> Void) throws {
    let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm, width: size, height: size, mipmapped: false)
    d.usage = .renderTarget
    d.storageMode = .private
    let target = device.makeTexture(descriptor: d)!
    var all: [Double] = []
    let lock = NSLock()
    var p = scrambled
    var last: MTLCommandBuffer?
    let start = Date()
    for i in 0..<60 {
        change(&p, i)
        last = try renderer.draw(p, to: target, in: work, wideColour: true) { ms in lock.withLock { all.append(ms) } }
    }
    last?.waitUntilCompleted()
    let wall = Date().timeIntervalSince(start) * 1000 / 60
    Thread.sleep(forTimeInterval: 0.05)
    let sorted = lock.withLock { all.sorted() }
    print(String(format: "time %@: %.2f ms a frame on the graphics chip (slowest %.2f), %.2f ms from start to finish", what, sorted[sorted.count / 2], sorted.last!, wall))
}
try measureChip()
try time("tilting, 16 pixels wide", size: 16) { p, i in p.held = simd_quatf(angle: Float(i) * 0.02, axis: [0, 1, 0]) * scrambled.held }
try time("turning, 16 pixels wide", size: 16) { p, i in p.high = Float(i) * 0.025 }
try time("tilting, half the size", size: 603) { p, i in p.held = simd_quatf(angle: Float(i) * 0.02, axis: [0, 1, 0]) * scrambled.held }
try time("tilting") { p, i in p.held = simd_quatf(angle: Float(i) * 0.02, axis: [0, 1, 0]) * scrambled.held }
try time("turning") { p, i in p.high = Float(i) * 0.025 }
exit(failures == 0 ? 0 : 1)
