import CoreGraphics
import Foundation
import Metal
import simd

/// Draws the cube with Metal. One frame is a finished picture: nothing builds up over time, so a cube looks the
/// same whether it's moving, still, or drawn once as a small picture.
final class CubeRenderer {
    enum Problem: Error { case noMetal, missing(String), failed(String) }

    /// Depth maps: how many pixels across. One piece covers about 50 of 256.
    static let mapSize = 256
    /// Light stored on the pieces: texels across one side of a piece, with their borders, and how many directions each looks in.
    static let texels = 16
    static let storeSize = (width: 6 * texels, height: 27 * texels)
    static let sights = 24
    static let bounces = 2
    /// On flat sides only one pixel in so many across and down looks at the lights. The depth maps are coarser than that anyway.
    static func apart(_ size: Int) -> Int { size >= 900 ? 3 : size >= 450 ? 2 : 1 }
    private static let framesAtOnce = 3
    private static let hdr = MTLPixelFormat.rgba16Float

    let device: MTLDevice
    var studio = CubeStudio() { didSet { lightsChanged = true } }

    private let queue: MTLCommandQueue
    private let shadow, front, soft, main, edges, finish: MTLRenderPipelineState
    private let direct, look, bounce: MTLComputePipelineState
    private let nearest: MTLDepthStencilState
    private var meshes: [Mesh] = []
    private let meshBuffer: MTLBuffer
    private let mark: MTLTexture
    private let placeBuffer: MTLBuffer
    private var lightBuffer: MTLBuffer
    private var lightCount = 0
    private var lightsChanged = false

    private struct Mesh { let vertices, indices, count: Int }

    /// What one cube on the screen keeps between frames. Pictures share one.
    final class Workspace {
        fileprivate var maps: MTLTexture?
        fileprivate let direct, bounced, sentA, sentB: MTLTexture
        fileprivate let sights: MTLBuffer
        fileprivate var sightsFor: SIMD3<Float>?
        fileprivate var front, depth, soft, sides, shaded, samples, sampleDepth, picture: MTLTexture?
        fileprivate let rows: [MTLBuffer], pieces: [MTLBuffer]
        fileprivate var turn = 0
        /// How many more frames may be on their way. Starts at 0, because iOS ends an app that lets go of one below its first value.
        fileprivate let free = DispatchSemaphore(value: 0)

        fileprivate init(_ device: MTLDevice) throws {
            func store() throws -> MTLTexture {
                let size = CubeRenderer.storeSize
                let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .rgba16Float, width: size.width, height: size.height, mipmapped: false)
                d.storageMode = .private
                d.usage = [.shaderRead, .shaderWrite]
                guard let t = device.makeTexture(descriptor: d) else { throw Problem.failed("light store") }
                return t
            }
            direct = try store()
            bounced = try store()
            sentA = try store()
            sentB = try store()
            sights = try device.buffer(CubeRenderer.storeSize.width * CubeRenderer.storeSize.height * CubeRenderer.sights * 8, .storageModePrivate)
            rows = try (0..<CubeRenderer.framesAtOnce).map { _ in try device.buffer(1024) }
            pieces = try (0..<CubeRenderer.framesAtOnce).map { _ in try device.buffer(27 * MemoryLayout<PieceRow>.stride) }
            for _ in 0..<CubeRenderer.framesAtOnce { free.signal() }
        }
    }

    init(device: MTLDevice, library: MTLLibrary, mesh: Data) throws {
        self.device = device
        guard let queue = device.makeCommandQueue() else { throw Problem.noMetal }
        self.queue = queue
        func function(_ name: String) throws -> MTLFunction {
            guard let f = library.makeFunction(name: name) else { throw Problem.missing(name) }
            return f
        }

        let s = MTLRenderPipelineDescriptor()
        s.vertexFunction = try function("shadowVertex")
        s.depthAttachmentPixelFormat = .depth16Unorm
        shadow = try device.makeRenderPipelineState(descriptor: s)

        func pipeline(_ vertex: String, _ fragment: String, _ colour: MTLPixelFormat, _ second: MTLPixelFormat = .invalid, depth: Bool = false, samples: Int = 1) throws -> MTLRenderPipelineState {
            let d = MTLRenderPipelineDescriptor()
            d.vertexFunction = try function(vertex)
            d.fragmentFunction = try function(fragment)
            d.colorAttachments[0].pixelFormat = colour
            d.colorAttachments[1].pixelFormat = second
            if depth { d.depthAttachmentPixelFormat = .depth32Float }
            d.rasterSampleCount = samples
            return try device.makeRenderPipelineState(descriptor: d)
        }
        front = try pipeline("cubeVertex", "frontFragment", .r8Uint, depth: true)
        soft = try pipeline("screenVertex", "softFragment", Self.hdr, .r8Uint)
        main = try pipeline("screenVertex", "cubeFragment", Self.hdr)
        edges = try pipeline("cubeVertex", "edgeFragment", Self.hdr, depth: true, samples: 4)
        finish = try pipeline("screenVertex", "finishFragment", .bgra8Unorm)

        let places = try device.makeComputePipelineState(function: function("gatherPlaces"))
        direct = try device.makeComputePipelineState(function: function("gatherDirect"))
        look = try device.makeComputePipelineState(function: function("gatherSights"))
        bounce = try device.makeComputePipelineState(function: function("gatherBounce"))

        let z = MTLDepthStencilDescriptor()
        z.depthCompareFunction = .less
        z.isDepthWriteEnabled = true
        guard let nearest = device.makeDepthStencilState(descriptor: z) else { throw Problem.noMetal }
        self.nearest = nearest

        // The mesh file: eight pairs of counts (vertices, indices), then each part. Full shapes first, then simple ones for shadows.
        guard mesh.count > 64 else { throw Problem.missing("cube.mesh") }
        let head = [UInt8](mesh.prefix(64))
        var counts = [Int](repeating: 0, count: 16)
        for (i, byte) in head.enumerated() { counts[i / 4] |= Int(byte) << (i % 4 * 8) }
        var at = 64
        for i in 0..<8 {
            let vertices = at
            at += (counts[i * 2] * 8 + 15) / 16 * 16
            meshes.append(Mesh(vertices: vertices, indices: at, count: counts[i * 2 + 1]))
            at += (counts[i * 2 + 1] * 2 + 15) / 16 * 16
        }
        guard at == mesh.count else { throw Problem.failed("cube.mesh has the wrong length") }
        // Not with a `withUnsafeBytes` around the copying: Xcode 26.6's optimiser then takes the buffer's address for a
        // thrown error, and the finished app closes while it starts.
        let meshBytes = mesh as NSData
        meshBuffer = try device.buffer(from: meshBytes.bytes, meshBytes.length)

        mark = try Self.drawMark(device, queue)
        placeBuffer = try device.buffer(Self.storeSize.width * 4 * Self.texels * 32, .storageModePrivate)
        lightBuffer = try device.buffer(16)
        try updateLights()

        guard let buffer = queue.makeCommandBuffer(), let e = buffer.makeComputeCommandEncoder() else { throw Problem.noMetal }
        e.setBuffer(placeBuffer, offset: 0, index: 0)
        var size = SIMD2(UInt32(Self.texels), UInt32(Self.sights))
        e.setBytes(&size, length: 8, index: 1)
        run(e, places, rows: 4 * Self.texels)
        e.endEncoding()
        buffer.commit()
        buffer.waitUntilCompleted()
        if let error = buffer.error { throw error }
    }

    func makeWorkspace() throws -> Workspace { try Workspace(device) }

    // MARK: Drawing

    /// Draws one frame. `done` hears how long the graphics chip took, in milliseconds.
    @discardableResult
    func draw(_ pose: CubePose, to target: MTLTexture, in work: Workspace, wideColour: Bool, skipClear: Bool = true,
              present: MTLDrawable? = nil, done: ((Double) -> Void)? = nil) throws -> MTLCommandBuffer {
        if lightsChanged { try updateLights() }
        let size = target.width
        try prepare(work, size)
        guard let maps = work.maps, let front = work.front, let depth = work.depth, let soft = work.soft, let sides = work.sides, let shaded = work.shaded,
              let samples = work.samples, let sampleDepth = work.sampleDepth, let picture = work.picture, let commands = queue.makeCommandBuffer() else { throw Problem.noMetal }
        // Never waits for long: a graphics chip that has stopped answering mustn't stop the app too.
        guard work.free.wait(timeout: .now() + 1) == .success else { throw Problem.failed("earlier frames") }
        var isSent = false
        defer { if !isSent { work.free.signal() } }
        work.turn = (work.turn + 1) % Self.framesAtOnce
        let rows = work.rows[work.turn], pieces = work.pieces[work.turn]
        let studioRows = studio.rows(pose, wideColour: wideColour, apart: Self.apart(size), skipClear: skipClear), pieceRows = studio.pieces(pose)
        rows.contents().copyMemory(from: studioRows, byteCount: studioRows.count * MemoryLayout<SIMD4<Float>>.stride)
        pieces.contents().copyMemory(from: pieceRows, byteCount: pieceRows.count * MemoryLayout<PieceRow>.stride)

        // 1. Depth maps from every point of light, side by side in one big picture
        let s = MTLRenderPassDescriptor()
        s.depthAttachment.texture = maps
        s.depthAttachment.loadAction = .clear
        s.depthAttachment.clearDepth = 1
        s.depthAttachment.storeAction = .store
        guard let e = commands.makeRenderCommandEncoder(descriptor: s) else { throw Problem.failed("depth maps") }
        e.setRenderPipelineState(shadow)
        e.setDepthStencilState(nearest)
        e.setFrontFacing(.counterClockwise)
        // Only the far side of each piece: a piece then never shades itself by mistake, and its own curve does the rest.
        e.setCullMode(.front)
        e.setVertexBuffer(pieces, offset: 0, index: 1)
        e.setVertexBuffer(lightBuffer, offset: 0, index: 2)
        drawPieces(e, simple: true, times: lightCount)
        e.endEncoding()

        // 2. Light on the pieces, and between them
        guard let c = commands.makeComputeCommandEncoder() else { throw Problem.failed("light") }
        var grid = SIMD2(UInt32(Self.texels), UInt32(Self.sights))
        c.setBuffer(rows, offset: 0, index: 0)
        c.setBuffer(pieces, offset: 0, index: 1)
        c.setBuffer(placeBuffer, offset: 0, index: 3)
        c.setBytes(&grid, length: 8, index: 4)
        c.setBuffer(work.sights, offset: 0, index: 2)
        let turned = SIMD3(Float(pose.axis), pose.low, pose.high)
        if work.sightsFor != turned {
            run(c, look, rows: Self.storeSize.height)
            work.sightsFor = turned
        }
        c.setBuffer(lightBuffer, offset: 0, index: 2)
        c.setTexture(maps, index: 0)
        c.setTexture(work.direct, index: 1)
        c.setTexture(work.sentA, index: 2)
        run(c, direct, rows: Self.storeSize.height)
        c.setBuffer(work.sights, offset: 0, index: 2)
        c.setTexture(work.bounced, index: 2)
        for i in 0..<Self.bounces {
            c.setTexture(i % 2 == 0 ? work.sentA : work.sentB, index: 0)
            c.setTexture(i % 2 == 0 ? work.sentB : work.sentA, index: 3)
            run(c, bounce, rows: Self.storeSize.height)
        }
        c.endEncoding()

        func pass(_ colour: MTLTexture, _ what: String, _ second: MTLTexture? = nil, depth: MTLTexture? = nil, keepDepth: Bool = false, into picture: MTLTexture? = nil) throws -> MTLRenderCommandEncoder {
            let d = MTLRenderPassDescriptor()
            d.colorAttachments[0].texture = colour
            d.colorAttachments[0].resolveTexture = picture
            d.colorAttachments[1].texture = second
            d.colorAttachments[1].loadAction = .dontCare
            d.colorAttachments[1].storeAction = .store
            d.colorAttachments[0].loadAction = depth == nil ? .dontCare : .clear
            d.colorAttachments[0].clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0)
            d.colorAttachments[0].storeAction = picture == nil ? .store : .multisampleResolve
            d.depthAttachment.texture = depth
            d.depthAttachment.loadAction = .clear
            d.depthAttachment.clearDepth = 1
            d.depthAttachment.storeAction = keepDepth ? .store : .dontCare
            guard let e = commands.makeRenderCommandEncoder(descriptor: d) else { throw Problem.failed(what) }
            e.setFrontFacing(.counterClockwise)
            e.setCullMode(depth == nil ? .none : .back)
            if depth != nil { e.setDepthStencilState(nearest) }
            e.setVertexBuffer(pieces, offset: 0, index: 1)
            e.setVertexBuffer(rows, offset: 0, index: 5)
            e.setFragmentBuffer(pieces, offset: 0, index: 1)
            e.setFragmentBuffer(lightBuffer, offset: 0, index: 2)
            e.setFragmentBuffer(rows, offset: 0, index: 5)
            return e
        }

        // 3. The picture: what's in front, the light where it changes slowly, then every pixel once, then smooth edges
        let g = try pass(front, "front", depth: depth, keepDepth: true)
        g.setRenderPipelineState(self.front)
        drawPieces(g, simple: false, times: 1)
        g.endEncoding()

        let l = try pass(soft, "soft light", sides)
        l.setRenderPipelineState(self.soft)
        l.setFragmentTextures([maps, work.direct, nil, nil, front, depth], range: 0..<6)
        l.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
        l.endEncoding()

        let r = try pass(shaded, "colours")
        r.setRenderPipelineState(main)
        r.setFragmentTextures([maps, work.direct, work.bounced, mark, front, depth, soft, sides], range: 0..<8)
        r.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
        r.endEncoding()

        let m = try pass(samples, "edges", depth: sampleDepth, into: picture)
        m.setRenderPipelineState(edges)
        m.setFragmentTextures([nil, work.direct, work.bounced, shaded, front], range: 0..<5)
        drawPieces(m, simple: false, times: 1)
        m.endEncoding()

        // 4. Tone mapping
        let f = try pass(target, "finish")
        f.setRenderPipelineState(finish)
        f.setFragmentTexture(picture, index: 0)
        f.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
        f.endEncoding()

        if let present { commands.present(present) }
        commands.addCompletedHandler { [free = work.free] b in
            free.signal()
            if b.error == nil { done?((b.gpuEndTime - b.gpuStartTime) * 1000) }
        }
        isSent = true
        commands.commit()
        return commands
    }

    /// A finished picture, for lists. Waits for it.
    func picture(_ pose: CubePose, size: Int, in work: Workspace, wideColour: Bool = true, skipClear: Bool = true) throws -> CGImage {
        let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm, width: size, height: size, mipmapped: false)
        d.usage = .renderTarget
        d.storageMode = .private
        guard let target = device.makeTexture(descriptor: d) else { throw Problem.failed("picture") }
        try draw(pose, to: target, in: work, wideColour: wideColour, skipClear: skipClear)
        let copy = try device.buffer(size * size * 4)
        try finishBlit(queue) {
            $0.copy(from: target, sourceSlice: 0, sourceLevel: 0, sourceOrigin: MTLOrigin(), sourceSize: MTLSize(width: size, height: size, depth: 1),
                    to: copy, destinationOffset: 0, destinationBytesPerRow: size * 4, destinationBytesPerImage: copy.length)
        }
        let pixels = Data(bytes: copy.contents(), count: copy.length)
        let info = CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue
        guard let space = CGColorSpace(name: wideColour ? CGColorSpace.displayP3 : CGColorSpace.sRGB),
              let provider = CGDataProvider(data: pixels as CFData),
              let image = CGImage(width: size, height: size, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: size * 4, space: space,
                                  bitmapInfo: CGBitmapInfo(rawValue: info), provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
        else { throw Problem.failed("picture") }
        return image
    }

    private func drawPieces(_ e: MTLRenderCommandEncoder, simple: Bool, times: Int) {
        for kind in 0..<4 {
            var list = CubeSlots.kinds.indices.filter { CubeSlots.kinds[$0] == kind }.map(UInt32.init)
            var count = UInt32(list.count)
            let mesh = meshes[kind + (simple ? 4 : 0)]
            e.setVertexBuffer(meshBuffer, offset: mesh.vertices, index: 0)
            e.setVertexBytes(&list, length: list.count * 4, index: 3)
            e.setVertexBytes(&count, length: 4, index: 4)
            e.drawIndexedPrimitives(type: .triangle, indexCount: mesh.count, indexType: .uint16, indexBuffer: meshBuffer,
                                    indexBufferOffset: mesh.indices, instanceCount: list.count * times)
        }
    }

    private func run(_ e: MTLComputeCommandEncoder, _ pipeline: MTLComputePipelineState, rows: Int) {
        e.setComputePipelineState(pipeline)
        e.dispatchThreadgroups(MTLSize(width: Self.storeSize.width / 8, height: rows / 8, depth: 1),
                               threadsPerThreadgroup: MTLSize(width: 8, height: 8, depth: 1))
    }

    // MARK: Getting ready

    private func updateLights() throws {
        let rows = studio.lights()
        lightCount = rows.count
        lightBuffer = try device.buffer(from: rows, rows.count * MemoryLayout<LightRow>.stride)
        lightsChanged = false
    }

    private func prepare(_ work: Workspace, _ size: Int) throws {
        let grid = CubeStudio.mapGrid(lightCount)
        if work.maps?.width != grid.x * Self.mapSize || work.maps?.height != grid.y * Self.mapSize {
            let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .depth16Unorm, width: grid.x * Self.mapSize, height: grid.y * Self.mapSize, mipmapped: false)
            d.storageMode = .private
            d.usage = [.renderTarget, .shaderRead]
            work.maps = device.makeTexture(descriptor: d)
        }
        guard work.picture?.width != size else { return }
        func texture(_ format: MTLPixelFormat, _ other: Int? = nil, samples: Int = 1) -> MTLTexture? {
            let size = other ?? size
            let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: format, width: size, height: size, mipmapped: false)
            d.usage = samples > 1 ? .renderTarget : [.renderTarget, .shaderRead]
            d.storageMode = .private
            if samples > 1 {
                d.textureType = .type2DMultisample
                d.sampleCount = samples
                // Lives only inside the graphics chip.
                #if !targetEnvironment(simulator)
                if device.supportsFamily(.apple1) { d.storageMode = .memoryless }
                #endif
            }
            return device.makeTexture(descriptor: d)
        }
        work.front = texture(.r8Uint)
        work.depth = texture(.depth32Float)
        // One more on each side, for the pixels beyond the last one that looked.
        work.soft = texture(Self.hdr, size / Self.apart(size) + 2)
        work.sides = texture(.r8Uint, size / Self.apart(size) + 2)
        work.shaded = texture(Self.hdr)
        work.samples = texture(Self.hdr, samples: 4)
        work.sampleDepth = texture(.depth32Float, samples: 4)
        work.picture = texture(Self.hdr)
    }

    /// The mark on the white centre, as a mask covering one piece.
    private static func drawMark(_ device: MTLDevice, _ queue: MTLCommandQueue) throws -> MTLTexture {
        let n = 1024
        guard let context = CGContext(data: nil, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n, space: CGColorSpaceCreateDeviceGray(),
                                      bitmapInfo: CGImageAlphaInfo.none.rawValue) else { throw Problem.failed("mark") }
        let path = CGMutablePath()
        for part in markOutline {
            path.addLines(between: part.map { CGPoint(x: $0.0 * Double(n) / 1000, y: Double(n) - $0.1 * Double(n) / 1000) })
            path.closeSubpath()
        }
        context.setFillColor(gray: 1, alpha: 1)
        context.addPath(path)
        context.fillPath(using: .evenOdd)
        let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .r8Unorm, width: n, height: n, mipmapped: true)
        d.usage = .shaderRead
        d.storageMode = .private
        let copy = try device.buffer(n * n)
        guard let texture = device.makeTexture(descriptor: d), let data = context.data else { throw Problem.failed("mark") }
        copy.contents().copyMemory(from: data, byteCount: n * n)
        try finishBlit(queue) {
            $0.copy(from: copy, sourceOffset: 0, sourceBytesPerRow: n, sourceBytesPerImage: n * n, sourceSize: MTLSize(width: n, height: n, depth: 1),
                    to: texture, destinationSlice: 0, destinationLevel: 0, destinationOrigin: MTLOrigin())
            $0.generateMipmaps(for: texture)
        }
        return texture
    }

    private static let markOutline: [[(Double, Double)]] = [
        [(500.0, 230.0), (730.7, 359.0), (668.4, 393.8), (500.0, 299.6), (396.1, 357.7), (504.6, 418.3),
         (532.3, 402.9), (456.2, 360.3), (502.3, 334.5), (638.5, 410.6), (500.0, 488.0), (269.3, 359.0)],
        [(255.0, 383.0), (485.7, 512.0), (485.7, 770.0), (425.7, 736.5), (425.7, 666.8), (317.3, 606.2),
         (317.3, 675.8), (255.0, 641.0)],
        [(317.3, 484.9), (425.7, 545.6), (425.7, 594.6), (317.3, 534.0)],
        [(514.3, 512.0), (562.7, 484.9), (682.7, 552.0), (682.7, 417.9), (745.0, 383.0), (745.0, 641.0),
         (712.7, 659.1), (576.6, 588.1), (576.6, 735.1), (514.3, 770.0)],
    ]
}

/// Copies something and waits for it, and for everything asked for earlier.
private func finishBlit(_ queue: MTLCommandQueue, _ work: (MTLBlitCommandEncoder) -> Void) throws {
    guard let commands = queue.makeCommandBuffer(), let e = commands.makeBlitCommandEncoder() else { throw CubeRenderer.Problem.noMetal }
    work(e)
    e.endEncoding()
    commands.commit()
    commands.waitUntilCompleted()
    if let error = commands.error { throw error }
}

private extension MTLDevice {
    func buffer(_ length: Int, _ options: MTLResourceOptions = .storageModeShared) throws -> MTLBuffer {
        guard let b = makeBuffer(length: length, options: options) else { throw CubeRenderer.Problem.failed("memory") }
        return b
    }

    func buffer(from bytes: UnsafeRawPointer, _ length: Int) throws -> MTLBuffer {
        guard let b = makeBuffer(bytes: bytes, length: length, options: .storageModeShared) else { throw CubeRenderer.Problem.failed("memory") }
        return b
    }
}
