import Metal
import Foundation
let d = MTLCreateSystemDefaultDevice()
guard let d else { print("no device"); exit(0) }
print("device", d.name)
print("raytracing", d.supportsRaytracing, "fromRender", d.supportsRaytracingFromRender, "motion", d.supportsPrimitiveMotionBlur)
let fams: [(String, MTLGPUFamily)] = [("apple1",.apple1),("apple4",.apple4),("apple5",.apple5),("apple6",.apple6),("apple7",.apple7),("apple8",.apple8),("apple9",.apple9),("mac2",.mac2),("common3",.common3),("metal3",.metal3)]
print("families", fams.filter { d.supportsFamily($0.1) }.map { $0.0 })
print("msaa4", d.supportsTextureSampleCount(4), "msl", "ok")
let src = """
#include <metal_stdlib>
#include <metal_raytracing>
using namespace metal; using namespace metal::raytracing;
kernel void k(primitive_acceleration_structure a [[buffer(0)]], device float *o [[buffer(1)]], uint i [[thread_position_in_grid]]) {
  ray r; r.origin = float3(0.1*i, 0.1, -1); r.direction = float3(0,0,1); r.min_distance = 0; r.max_distance = 10;
  intersector<triangle_data> t; auto h = t.intersect(r, a); o[i] = h.type == intersection_type::none ? -1 : h.distance;
}
"""
do {
  let q = d.makeCommandQueue()!
  let lib = try d.makeLibrary(source: src, options: nil)
  let p = try d.makeComputePipelineState(function: lib.makeFunction(name: "k")!)
  if d.supportsRaytracing {
    let v: [Float] = [0,0,0, 1,0,0, 0,1,0]
    let vb = d.makeBuffer(bytes: v, length: 36)!
    let g = MTLAccelerationStructureTriangleGeometryDescriptor(); g.vertexBuffer = vb; g.vertexStride = 12; g.triangleCount = 1
    let desc = MTLPrimitiveAccelerationStructureDescriptor(); desc.geometryDescriptors = [g]
    let s = d.accelerationStructureSizes(descriptor: desc)
    let a = d.makeAccelerationStructure(size: s.accelerationStructureSize)!
    let sc = d.makeBuffer(length: max(16, s.buildScratchBufferSize), options: .storageModePrivate)!
    let cb = q.makeCommandBuffer()!
    let e = cb.makeAccelerationStructureCommandEncoder()!; e.build(accelerationStructure: a, descriptor: desc, scratchBuffer: sc, scratchBufferOffset: 0); e.endEncoding()
    let o = d.makeBuffer(length: 64)!
    let c = cb.makeComputeCommandEncoder()!; c.setComputePipelineState(p); c.setAccelerationStructure(a, bufferIndex: 0); c.setBuffer(o, offset: 0, index: 1); c.useResource(a, usage: .read)
    c.dispatchThreads(MTLSize(width: 12, height: 1, depth: 1), threadsPerThreadgroup: MTLSize(width: 12, height: 1, depth: 1)); c.endEncoding()
    cb.commit(); cb.waitUntilCompleted()
    let f = o.contents().bindMemory(to: Float.self, capacity: 12)
    print("trace status", cb.status.rawValue, cb.error.map { "\($0)" } ?? "ok", (0..<12).map { f[$0] })
  }
} catch { print("error", error) }
