import Foundation
import simd

/// A cube as 54 letters in the order U R F D L B, the same as src/cube/state.ts.
/// Axes: x points right (red), y up (white), z towards you (green).
struct CubeState: Equatable {
    static let faces: [Character] = ["U", "R", "F", "D", "L", "B"]
    static let normals: [Character: SIMD3<Int>] = [
        "U": [0, 1, 0], "R": [1, 0, 0], "F": [0, 0, 1], "D": [0, -1, 0], "L": [-1, 0, 0], "B": [0, 0, -1],
    ]
    static let solved = CubeState(String(faces.flatMap { Array(repeating: $0, count: 9) }))!

    private(set) var letters: [Character]

    init?(_ text: String) {
        letters = Array(text)
        guard letters.count == 54, letters.allSatisfy({ Self.normals[$0] != nil }) else { return nil }
    }

    private struct Facelet: Hashable { let slot, normal: SIMD3<Int> }

    private static let facelets: [Facelet] = faces.flatMap { face in
        (0..<9).map { i in
            let row = i / 3 - 1, col = i % 3 - 1
            let slot: SIMD3<Int>
            switch face {
            case "U": slot = [col, 1, row]
            case "R": slot = [1, -row, -col]
            case "F": slot = [col, -row, 1]
            case "D": slot = [col, -1, -row]
            case "L": slot = [-1, -row, col]
            default: slot = [-col, -row, -1]
            }
            return Facelet(slot: slot, normal: normals[face]!)
        }
    }
    private static let index = Dictionary(uniqueKeysWithValues: facelets.enumerated().map { ($1, $0) })

    /// The colour on this side of the piece in this slot, if that side faces out.
    func letter(slot: SIMD3<Int>, side: SIMD3<Int>) -> Character? {
        Self.index[Facelet(slot: slot, normal: side)].map { letters[$0] }
    }

    /// The colours of the piece in this slot, in alphabetical order. Every piece has its own.
    func name(slot: SIMD3<Int>) -> String {
        String(Self.normals.values.compactMap { letter(slot: slot, side: $0) }.sorted())
    }

    private static func turned(_ v: SIMD3<Int>, _ face: Character) -> SIMD3<Int> {
        switch face {
        case "U": return [-v.z, v.y, v.x]
        case "D": return [v.z, v.y, -v.x]
        case "R": return [v.x, v.z, -v.y]
        case "L": return [v.x, -v.z, v.y]
        case "F": return [v.y, -v.x, v.z]
        default: return [-v.y, v.x, v.z]
        }
    }

    mutating func turn(_ face: Character, quarters: Int) {
        let normal = Self.normals[face]!
        for _ in 0..<(((quarters % 4) + 4) % 4) {
            let before = letters
            for (i, f) in Self.facelets.enumerated() where (f.slot &* normal).wrappedSum() == 1 {
                letters[Self.index[Facelet(slot: Self.turned(f.slot, face), normal: Self.turned(f.normal, face))]!] = before[i]
            }
        }
    }
}

enum CubeSlots {
    /// All 27 places, in the order the shaders number them. The middle one is the core.
    static let all: [SIMD3<Int>] = (0..<27).map { [$0 / 9 - 1, $0 / 3 % 3 - 1, $0 % 3 - 1] }
    static let core = 13

    /// 0 corner, 1 edge, 2 centre, 3 core.
    static let kinds: [Int] = all.map { 3 - abs($0.x) - abs($0.y) - abs($0.z) }

    /// How each piece's own axes sit in its slot. Shapes point outward along +x+y+z, +x+z and +z.
    static let places: [simd_float3x3] = zip(all, kinds).map { slot, kind in
        if kind == 3 { return matrix_identity_float3x3 }
        let canonical: SIMD3<Int> = kind == 0 ? [1, 1, 1] : kind == 1 ? [1, 0, 1] : [0, 0, 1]
        let axes: [SIMD3<Int>] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
        for a in axes {
            for b in axes where (a &* b).wrappedSum() == 0 {
                let c = cross(a, b)
                if a &* canonical.x &+ b &* canonical.y &+ c &* canonical.z == slot { return matrix(a, b, c) }
            }
        }
        fatalError("Every slot has a rotation")
    }

    static func cross(_ a: SIMD3<Int>, _ b: SIMD3<Int>) -> SIMD3<Int> {
        [a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x]
    }

    static func matrix(_ a: SIMD3<Int>, _ b: SIMD3<Int>, _ c: SIMD3<Int>) -> simd_float3x3 {
        simd_float3x3(SIMD3<Float>(a), SIMD3<Float>(b), SIMD3<Float>(c))
    }
}

/// How far away the cube is seen from, and how much fits across a square picture at its centre, both in pieces.
struct CubeCamera: Equatable {
    var distance: Float = 17
    var field: Float = 5.55
}

/// One moment: everything that decides what the cube looks like.
struct CubePose: Equatable {
    var state = CubeState.solved
    /// Clockwise quarter turns the white centre has made, so its mark points the right way.
    var whiteTurns = 0
    /// How the cube is held. No rotation is white up, green in front.
    var held = simd_quatf(ix: 0, iy: 0, iz: 0, r: 1)
    /// The axis being turned (0 x, 1 y, 2 z), and how far its two outer layers are round, clockwise in radians.
    var axis = 1
    var low: Float = 0
    var high: Float = 0
    /// How black each piece is, by name. Missing means not at all.
    var black: [String: Float] = [:]
    var camera = CubeCamera()

    var isTurning: Bool { low != 0 || high != 0 }

    /// Held with one face up and another in front.
    static func held(up: Character, front: Character) -> simd_quatf? {
        guard let u = CubeState.normals[up], let f = CubeState.normals[front], (u &* f).wrappedSum() == 0 else { return nil }
        return simd_quatf(CubeSlots.matrix(CubeSlots.cross(u, f), u, f).transpose)
    }

    static func layer(_ face: Character) -> (axis: Int, isHigh: Bool) {
        let n = CubeState.normals[face]!
        return (n.x != 0 ? 0 : n.y != 0 ? 1 : 2, n.wrappedSum() > 0)
    }
}
