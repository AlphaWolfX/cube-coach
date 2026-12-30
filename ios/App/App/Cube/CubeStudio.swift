import Foundation
import simd

/// The lights, the plastic and the camera. Lengths are in pieces. x right, y up, z towards the camera (level).
struct CubeStudio {
    struct Panel { var at: SIMD3<Float>; var size: SIMD2<Float>; var watts: Float; var isReflected: Bool; /** One of `steps`. */ var points: Int }
    /// A soft glow that only reflections see: never a panel with an edge.
    struct Patch { var towards: SIMD3<Float>; var strength: Float; var tightness: Float }

    var distance: Float = 17
    var elevation: Float = 32
    /// How much of the world fits across a square picture, at the cube's centre.
    var field: Float = 5.55
    var yaw: Float = -40

    var panels = [
        Panel(at: [-5, 11, 7], size: [7, 5], watts: 1500, isReflected: false, points: 21),
        Panel(at: [6, 5, 9], size: [6, 6], watts: 420, isReflected: false, points: 8),
        Panel(at: [10, 4, -1], size: [1.4, 9], watts: 420, isReflected: true, points: 5),
        Panel(at: [-10, 4, -2], size: [1.4, 9], watts: 420, isReflected: true, points: 5),
    ]
    /// Even light from everywhere, and how many directions stand for it.
    var sky: Float = 0.16
    var skyPoints = 18

    var patches = [
        Patch(towards: [-0.35, 0.75, -1], strength: 0.16, tightness: 4),
        Patch(towards: [-1, -0.35, 0.55], strength: 0.45, tightness: 6),
        Patch(towards: [1, -0.3, 0.6], strength: 0.40, tightness: 6),
    ]
    var sheen: Float = 0.03
    /// How strongly black pieces reflect it all. Nothing white may show in them.
    var blackShine: Float = 1
    /// How much of the lights the flat sides of black pieces mirror at angles where they could.
    var blackMirror: Float = 0

    var colours: [Character: String] = ["U": "eeeeec", "D": "ffec00", "F": "12bf1c", "B": "0063d8", "R": "d8100c", "L": "ff7600"]
    var mark = "0b3fe6"
    var shell = (roughness: Float(0.34), ior: Float(1.49), coat: Float(1), coatIor: Float(1.5))
    var inner = (colour: "dcdad8", roughness: Float(0.55), coat: Float(0.15), reflected: Float(0.012))
    var core = "3a3c40"
    var black = (colour: "232528", edge: "2c2f33", inner: "17181b", roughness: Float(0.36), specular: Float(0.45), coat: Float(0.35))

    /// The hidden walls are frosted white with a little of the piece's own colours, and corners have a honeycomb whose
    /// lines are this bright. The last two are for the real thing and not in the Blender pictures: the lines stand out a
    /// little, and light comes through from the coloured sides. 0 leaves them out.
    var frost = (tint: Float(0.1), lines: Float(0.86), relief: Float(0.12), through: Float(0.12))
    /// No real piece sits perfectly straight. In degrees; 0 for comparing with Blender.
    var crooked: Float = 0.12

    var exposure: Float = 1
    /// How far a lens spreads an edge, in pixels.
    var softness: Float = 0.25

    /// sRGB hex to linear light.
    static func linear(_ hex: String) -> SIMD3<Float> {
        let v = UInt32(hex, radix: 16) ?? 0
        func channel(_ shift: UInt32) -> Float {
            let c = Float((v >> shift) & 255) / 255
            return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
        }
        return [channel(16), channel(8), channel(0)]
    }
}

// MARK: The rows the shaders read. The order has to match Cube.metal.

struct LightRow { var map: simd_float4x4; var at, facing, strip: SIMD4<Float> }
struct PieceRow { var place: simd_float4x4; var x, y, z, look: SIMD4<Float> }

extension CubeStudio {
    /// For each number of points a panel can have: a Fibonacci number, with the one before it.
    private static let steps = [3: 2, 5: 3, 8: 5, 13: 8, 21: 13, 34: 21]

    /// The far corners of the cube reach 2.6 from its middle.
    private static let reach: Float = 2.62

    private static func facing(_ from: SIMD3<Float>) -> (u: SIMD3<Float>, v: SIMD3<Float>, f: SIMD3<Float>) {
        let f = normalize(from)
        let u = abs(f.y) < 0.999 ? normalize(cross([0, 1, 0], f)) : [1, 0, 0]
        return (u, cross(f, u), f)
    }

    private static func view(from: SIMD3<Float>) -> simd_float4x4 {
        let (u, v, f) = facing(from)
        return simd_float4x4(rows: [
            SIMD4(u, -dot(u, from)), SIMD4(v, -dot(v, from)), SIMD4(f, -dot(f, from)), SIMD4(0, 0, 0, 1),
        ])
    }

    private static func lens(_ zoom: Float, near: Float, far: Float) -> simd_float4x4 {
        simd_float4x4(rows: [
            SIMD4(zoom, 0, 0, 0), SIMD4(0, zoom, 0, 0), SIMD4(0, 0, -far / (far - near), -far * near / (far - near)), SIMD4(0, 0, -1, 0),
        ])
    }

    /// How the depth maps are laid out in their one big picture: across, down.
    static func mapGrid(_ count: Int) -> SIMD2<Int> {
        let across = Int(Double(count).squareRoot().rounded(.up))
        return [across, (count + across - 1) / across]
    }

    func lights() -> [LightRow] {
        var rows: [LightRow] = []
        var strips: Float = 0
        for panel in panels {
            let (u, v, f) = Self.facing(panel.at)
            let radiance = panel.watts / (.pi * panel.size.x * panel.size.y)
            let each = radiance * panel.size.x * panel.size.y / Float(panel.points)
            for i in 0..<panel.points {
                // A Fibonacci lattice: no two points share a line, so no two shadow edges fall in the same place.
                let along = (Float(i) + 0.5) / Float(panel.points) * 2 - 1
                var across = (Float(i * Self.steps[panel.points]! % panel.points) + 0.5) / Float(panel.points) * 2 - 1
                if panel.isReflected { across *= 0.5 }
                let at = panel.at + u * (across * panel.size.x / 2) + v * (along * panel.size.y / 2)
                let d = length(at), r = Self.reach
                let map = Self.lens((d * d - r * r).squareRoot() / r, near: d - r, far: d + r) * Self.view(from: at)
                rows.append(LightRow(map: map, at: SIMD4(at, each), facing: SIMD4(-f, panel.isReflected ? each : 0),
                                     strip: [panel.isReflected ? strips : -1, along, 2 / Float(panel.points), 0]))
            }
            if panel.isReflected { strips += 1 }
        }
        for i in 0..<skyPoints {
            let y = 1 - (Float(i) + 0.5) / Float(skyPoints) * 2, a = 2.399963 * Float(i), r = (1 - y * y).squareRoot()
            let d = SIMD3(r * cos(a), y, r * sin(a)), reach = Self.reach
            let (u, v, f) = Self.facing(d)
            let map = simd_float4x4(rows: [SIMD4(u / reach, 0), SIMD4(v / reach, 0), SIMD4(-f / (2 * reach), 0.5), SIMD4(0, 0, 0, 1)])
            rows.append(LightRow(map: map, at: SIMD4(d, 1), facing: SIMD4(-d, 0), strip: [-1, 0, 1, 0]))
        }
        let grid = Self.mapGrid(rows.count)
        for i in rows.indices {
            let x = Float(i % grid.x * 2 + 1) / Float(grid.x) - 1, y = 1 - Float(i / grid.x * 2 + 1) / Float(grid.y)
            let square = simd_float4x4([1 / Float(grid.x), 0, 0, 0], [0, 1 / Float(grid.y), 0, 0], [0, 0, 1, 0], [x, y, 0, 1])
            rows[i].map = square * rows[i].map
        }
        return rows
    }

    /// The whole cube, and each of the three layers along the turning axis: their own axes to the studio.
    private func layers(_ pose: CubePose) -> (whole: simd_float3x3, layers: [simd_float3x3]) {
        let whole = simd_float3x3(simd_quatf(angle: yaw * .pi / 180, axis: [0, 1, 0]) * pose.held)
        var axis = SIMD3<Float>(repeating: 0)
        axis[pose.axis] = 1
        // Clockwise as seen from outside: the two ends turn opposite ways round the axis.
        return (whole, [whole * simd_float3x3(simd_quatf(angle: pose.low, axis: axis)), whole,
                        whole * simd_float3x3(simd_quatf(angle: -pose.high, axis: axis))])
    }

    func pieces(_ pose: CubePose) -> [PieceRow] {
        let layers = self.layers(pose).layers
        let paint = colours.mapValues { SIMD4(Self.linear($0), 0) }
        return CubeSlots.all.enumerated().map { i, slot in
            let kind = CubeSlots.kinds[i]
            let turn = layers[slot[pose.axis] + 1]
            if kind == 3 {
                let colour = SIMD4(Self.linear(core), 0)
                return PieceRow(place: Self.rigid(layers[1], [0, 0, 0]), x: colour, y: colour, z: colour, look: [3, 0, 0, 0])
            }
            var own = CubeSlots.places[i]
            var marked: Float = 0
            if kind == 2, pose.state.letter(slot: slot, side: slot) == "U" {
                own = Self.markPlace(slot, turns: pose.whiteTurns)
                marked = 1
            }
            func side(_ axis: SIMD3<Float>) -> SIMD4<Float> {
                pose.state.letter(slot: slot, side: SIMD3<Int>(axis, rounding: .toNearestOrAwayFromZero)).flatMap { paint[$0] } ?? [0, 0, 0, 0]
            }
            let name = pose.state.name(slot: slot), dark = pose.black[name] ?? 0
            let lean = Self.lean(name, slot, pose.state) * (crooked * .pi / 180)
            let tipped = simd_float3x3(simd_quatf(ix: lean.x / 2, iy: lean.y / 2, iz: lean.z / 2, r: 1).normalized)
            return PieceRow(place: Self.rigid(turn * tipped * own, turn * SIMD3<Float>(slot)), x: side(own.columns.0), y: side(own.columns.1),
                            z: side(own.columns.2), look: [Float(kind), dark, marked * (1 - dark), 0])
        }
    }

    /// Which way a piece leans, up to 1 round each side it shows. Every piece has its own way and takes it along.
    private static func lean(_ name: String, _ slot: SIMD3<Int>, _ state: CubeState) -> SIMD3<Float> {
        CubeState.normals.values.reduce([0, 0, 0]) { sum, side in
            guard let letter = state.letter(slot: slot, side: side) else { return sum }
            let seed = (name + String(letter)).unicodeScalars.reduce(UInt32(17)) { ($0 ^ $1.value) &* 16_777_619 }
            return sum + SIMD3<Float>(side) * (Float(seed >> 8 & 1023) / 511.5 - 1)
        }
    }

    /// In a solved cube the top of the mark points at the blue side. It turns with its centre.
    private static func markPlace(_ slot: SIMD3<Int>, turns: Int) -> simd_float3x3 {
        let n = SIMD3<Float>(slot)
        let up: SIMD3<Float> = slot.y == 1 ? [0, 0, -1] : slot.y == 0 ? [0, 1, 0] : [0, 0, 1]
        let u = (simd_quatf(angle: -Float(turns) * .pi / 2, axis: n).act(up)).rounded(.toNearestOrAwayFromZero)
        return simd_float3x3(cross(u, n), u, n)
    }

    private static func rigid(_ r: simd_float3x3, _ t: SIMD3<Float>) -> simd_float4x4 {
        simd_float4x4(SIMD4(r.columns.0, 0), SIMD4(r.columns.1, 0), SIMD4(r.columns.2, 0), SIMD4(t, 1))
    }

    func rows(_ pose: CubePose, wideColour: Bool, skipClear: Bool = true) -> [SIMD4<Float>] {
        let up = elevation * .pi / 180
        let eye = SIMD3<Float>(0, sin(up), cos(up)) * distance
        let view = Self.lens(2 * distance / field, near: distance - 3, far: distance + 3) * Self.view(from: eye)
        let back = view.inverse
        var rows = [view.columns.0, view.columns.1, view.columns.2, view.columns.3, back.columns.0, back.columns.1, back.columns.2, back.columns.3, SIMD4(eye, 0)]
        for layer in layers(pose).layers {
            rows += [SIMD4(layer.columns.0, 0), SIMD4(layer.columns.1, 0), SIMD4(layer.columns.2, 0)]
        }
        var axis = SIMD4<Float>(0, 0, 0, pose.isTurning ? 1 : 0)
        axis[pose.axis] = 1
        rows += [axis, [Float(panels.reduce(0) { $0 + $1.points }), Float(skyPoints), sky, skipClear ? 1 : 0]]
        for patch in patches { rows.append(SIMD4(normalize(patch.towards), patch.strength)) }
        rows.append([patches[0].tightness, patches[1].tightness, patches[2].tightness, sheen])
        for panel in panels where panel.isReflected {
            let (u, v, f) = Self.facing(panel.at)
            rows += [SIMD4(panel.at, panel.watts / (.pi * panel.size.x * panel.size.y)), SIMD4(u * panel.size.x / 2, 0),
                     SIMD4(v * panel.size.y / 2, 0), SIMD4(-f, 0)]
        }
        let square = { (r: Float) in r * r }
        let mirror = square((shell.ior - 1) / (shell.ior + 1)) * black.specular
        rows += [
            [square(shell.roughness), shell.ior, shell.coat, shell.coatIor],
            SIMD4(Self.linear(inner.colour), square(inner.roughness)),
            SIMD4(Self.linear(black.colour), square(black.roughness)),
            SIMD4(Self.linear(black.edge), black.coat),
            SIMD4(Self.linear(black.inner), (1 + mirror.squareRoot()) / (1 - mirror.squareRoot())),
            [inner.coat, inner.reflected, blackShine, blackMirror],
            [frost.tint, frost.lines, frost.relief, frost.through],
            SIMD4(Self.linear(mark), 0),
            [exposure, wideColour ? 1 : 0, 0, softness],
        ]
        return rows
    }
}
