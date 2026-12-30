import Foundation
import simd

/// Turns what the page asks for into smooth movement. Knows nothing about drawing or clocks: time is passed in.
struct CubeMotion {
    static let turnTime = 0.11
    /// A turn on another axis has to wait; this is how long at most.
    static let hurry = 0.03
    static let holdTime = 0.06
    static let fadeTime = 0.2

    private(set) var pose = CubePose()

    private struct Sweep {
        var face: Character
        var from: Double
        var to: Double
        var start: Double
        var time: Double

        func angle(_ now: Double) -> Double {
            let left = 1 - min(max((now - start) / time, 0), 1)
            return to + (from - to) * left * left * left
        }
        func isDone(_ now: Double) -> Bool { now >= start + time }
    }
    private enum Step { case turn(Character, Int), hold(simd_quatf) }

    private var sweeps: [Sweep] = []
    private var waiting: [Step] = []
    private var placed: (face: Character, progress: Double)?
    /// Follows the gyro closely; a change of hold moves in step with the turns around it.
    private var target = simd_quatf(ix: 0, iy: 0, iz: 0, r: 1)
    private var swing: (from: simd_quatf, start: Double)?
    private var lit: Set<String>?
    private var last: Double?
    /// The first frame starts where it should be instead of moving there.
    private var hasStarted = false

    /// Nothing is moving, and drawing again would give the same picture.
    private(set) var isStill = true

    // MARK: What the page asks for

    mutating func show(_ state: CubeState) {
        sweeps = []
        waiting = []
        placed = nil
        pose.state = state
        pose.low = 0
        pose.high = 0
        isStill = false
    }

    mutating func turn(_ face: Character, quarters: Int) {
        guard CubeState.normals[face] != nil else { return }
        placed = nil
        waiting.append(.turn(face, quarters == 3 ? -1 : quarters))
        isStill = false
    }

    /// Holds one layer part of the way round, in clockwise quarter turns. 0 lets go.
    mutating func place(_ face: Character, progress: Double) {
        guard CubeState.normals[face] != nil else { return }
        finishAll()
        placed = progress == 0 ? nil : (face, progress)
        isStill = false
    }

    mutating func hold(_ q: simd_quatf) {
        guard q.length > 0.5 else { return }
        swing = nil
        target = q.normalized
        isStill = false
    }

    mutating func setHold(_ q: simd_quatf) {
        waiting.append(.hold(q.normalized))
        isStill = false
    }

    /// Pieces named by their letters, in any order. Everything else goes black; nil brings all colours back.
    mutating func highlight(_ pieces: [String]?, atOnce: Bool = false) {
        lit = pieces.map { Set($0.map { String($0.sorted()) }) }
        if atOnce { fade(1) }
        isStill = false
    }

    mutating func look(from camera: CubeCamera) {
        pose.camera = camera
        isStill = false
    }

    // MARK: Time

    /// Call before moving again after a rest, so the rest itself doesn't count as time.
    mutating func rest(until now: Double) { last = now }

    mutating func advance(to now: Double) {
        let step = min(max(now - (last ?? now), 0), 0.1)
        last = now
        finishTurns(now)
        startWaiting(now)
        pose.low = 0
        pose.high = 0
        for sweep in sweeps { set(sweep.face, sweep.angle(now)) }
        if let placed { set(placed.face, placed.progress * .pi / 2) }

        var moving = !sweeps.isEmpty || !waiting.isEmpty
        if let swing {
            let left = 1 - min(max((now - swing.start) / Self.turnTime, 0), 1)
            pose.held = simd_slerp(target, swing.from, Float(left * left * left)).normalized
            if left == 0 { self.swing = nil } else { moving = true }
        } else {
            let away = 1 - abs(simd_dot(pose.held.vector, target.vector))
            // A few hundredths of a degree: less than can be seen.
            if away < 3e-8 || !hasStarted {
                pose.held = target
            } else {
                pose.held = simd_slerp(pose.held, target, Float(1 - exp(-step / Self.holdTime))).normalized
                moving = true
            }
        }
        moving = fade(Float(step / Self.fadeTime)) || moving
        isStill = !moving
        hasStarted = true
    }

    /// Straight to the end of every movement, for pictures and for tests.
    mutating func settle() {
        finishAll()
        swing = nil
        pose.held = target
        pose.low = 0
        pose.high = 0
        if let placed { set(placed.face, placed.progress * .pi / 2) }
        fade(1)
    }

    /// Every turn that's under way or waiting is done.
    private mutating func finishAll() {
        for step in [Step](sweeps.map { Step.turn($0.face, Int(($0.to / (.pi / 2)).rounded())) }) + waiting {
            switch step {
            case let .turn(face, quarters): commit(face, quarters)
            case let .hold(q): target = q
            }
        }
        sweeps = []
        waiting = []
    }

    // MARK: Turns

    private mutating func set(_ face: Character, _ angle: Double) {
        let layer = CubePose.layer(face)
        pose.axis = layer.axis
        if layer.isHigh { pose.high = Float(angle) } else { pose.low = Float(angle) }
    }

    private mutating func commit(_ face: Character, _ quarters: Int) {
        pose.state.turn(face, quarters: quarters)
        // The mark rides on the white centre, which only its own turns move.
        if face == "U" { pose.whiteTurns = (((pose.whiteTurns + quarters) % 4) + 4) % 4 }
    }

    private mutating func finishTurns(_ now: Double) {
        for sweep in sweeps where sweep.isDone(now) { commit(sweep.face, Int((sweep.to / (.pi / 2)).rounded())) }
        sweeps.removeAll { $0.isDone(now) }
    }

    private mutating func startWaiting(_ now: Double) {
        while let next = waiting.first {
            switch next {
            case let .hold(q):
                target = q
                if hasStarted { swing = (pose.held, now) }
            case let .turn(face, quarters):
                let by = Double(quarters) * .pi / 2
                if let other = sweeps.first, CubePose.layer(other.face).axis != CubePose.layer(face).axis {
                    // Another axis has to line up first, quickly.
                    for i in sweeps.indices where sweeps[i].start + sweeps[i].time > now + Self.hurry {
                        sweeps[i].from = sweeps[i].angle(now)
                        sweeps[i].start = now
                        sweeps[i].time = Self.hurry
                    }
                    return
                }
                if let i = sweeps.firstIndex(where: { $0.face == face }) {
                    // The same face again: carry on from where it is, further or back.
                    sweeps[i] = Sweep(face: face, from: sweeps[i].angle(now), to: sweeps[i].to + by, start: now, time: Self.turnTime)
                } else {
                    sweeps.append(Sweep(face: face, from: 0, to: by, start: now, time: Self.turnTime))
                }
            }
            waiting.removeFirst()
        }
    }

    // MARK: Colours

    /// Moves every piece's black towards where it should be. Returns whether any of them moved.
    @discardableResult private mutating func fade(_ step: Float) -> Bool {
        var moved = false
        for (i, slot) in CubeSlots.all.enumerated() where i != CubeSlots.core {
            let name = pose.state.name(slot: slot)
            let to: Float = lit == nil || lit!.contains(name) ? 0 : 1
            let now = pose.black[name] ?? 0
            if now == to { continue }
            let next = to > now ? min(now + step, to) : max(now - step, to)
            pose.black[name] = next == 0 ? nil : next
            moved = true
        }
        return moved
    }
}
