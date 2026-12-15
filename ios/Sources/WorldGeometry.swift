import ARKit
import Metal
import UIKit
import simd

/// Depth is screen-space and expires every frame. The sparse navigation boxes are
/// world-space, keyed to the existing placement anchor, and refreshed at ~3 Hz.
struct WorldGeometry {
    private(set) var enabled = false
    private var depth = false
    private var mesh = false
    private var fallback = false
    private var nextBoxes: TimeInterval = 0

    mutating func request(_ value: Bool) {
        enabled = value
        fallback = false
    }

    mutating func configure(_ config: ARWorldTrackingConfiguration) {
        depth = enabled && !fallback && ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth)
        mesh = enabled && !fallback && ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh)
        if enabled && !fallback { config.planeDetection = [.horizontal, .vertical] }
        if depth { config.frameSemantics.insert(.sceneDepth) }
        if mesh { config.sceneReconstruction = .mesh }
        nextBoxes = 0
    }

    mutating func recover() -> Bool {
        guard enabled, !fallback else { return false }
        fallback = true
        return true
    }

    mutating func append(to payload: inout [String: Any], frame: ARFrame, viewport: CGSize,
                         orientation: UIInterfaceOrientation, origin: SIMD4<Float>?, tracked: Bool) {
        guard enabled else {
            payload["depthMode"] = "深度オフ"
            payload["boxes"] = []
            return
        }
        guard tracked else {
            payload["depthMode"] = "追跡待ち"
            payload["boxes"] = []
            nextBoxes = 0
            return
        }
        var mode = fallback ? "水平面のみ（復旧）" : "深度非対応・平面のみ"
        if depth {
            mode = "深度準備中"
            if let data = frame.sceneDepth {
                let transform = frame.displayTransform(for: orientation, viewportSize: viewport).inverted()
                if let grid = Self.grid(data, transform: transform) {
                    payload["depth"] = grid
                    mode = "ARKit 深度"
                }
            }
        }
        payload["depthMode"] = mesh ? (mode + "・メッシュ") : mode
        guard let origin else { payload["boxes"] = []; nextBoxes = 0; return }
        if frame.timestamp >= nextBoxes {
            nextBoxes = frame.timestamp + 1.0 / 3
            payload["boxes"] = Self.boxes(frame.anchors, origin: origin, mesh: mesh)
        }
    }

    private static func grid(_ data: ARDepthData, transform: CGAffineTransform) -> [String: Any]? {
        let map = data.depthMap
        let width = CVPixelBufferGetWidth(map), height = CVPixelBufferGetHeight(map)
        let row = CVPixelBufferGetBytesPerRow(map)
        guard CVPixelBufferGetPixelFormatType(map) == kCVPixelFormatType_DepthFloat32,
              row >= width * 4, CVPixelBufferLockBaseAddress(map, .readOnly) == kCVReturnSuccess else { return nil }
        defer { CVPixelBufferUnlockBaseAddress(map, .readOnly) }
        guard let raw = CVPixelBufferGetBaseAddress(map) else { return nil }
        let confidence = data.confidenceMap
        if let confidence {
            guard CVPixelBufferGetWidth(confidence) == width, CVPixelBufferGetHeight(confidence) == height,
                  CVPixelBufferGetBytesPerRow(confidence) >= width,
                  CVPixelBufferLockBaseAddress(confidence, .readOnly) == kCVReturnSuccess else { return nil }
        }
        defer { if let confidence { CVPixelBufferUnlockBaseAddress(confidence, .readOnly) } }
        let bytes = UnsafeRawBufferPointer(start: raw, count: CVPixelBufferGetDataSize(map))
        var quality: UnsafeRawBufferPointer?
        var qualityRow = 0
        if let confidence {
            guard let q = CVPixelBufferGetBaseAddress(confidence) else { return nil }
            quality = UnsafeRawBufferPointer(start: q, count: CVPixelBufferGetDataSize(confidence))
            qualityRow = CVPixelBufferGetBytesPerRow(confidence)
        }
        let w = 96, h = 72
        guard let samples = SceneMath.grid(width: width, height: height, bytes: bytes, row: row,
                                          quality: quality, qualityRow: qualityRow, cols: w, rows: h,
                                          origin: SIMD2(Double(transform.tx), Double(transform.ty)),
                                          right: SIMD2(Double(transform.a), Double(transform.b)),
                                          down: SIMD2(Double(transform.c), Double(transform.d))) else { return nil }
        let base64 = samples.withUnsafeBytes { Data($0).base64EncodedString() }
        return ["w": w, "h": h, "mm": base64]
    }

    private static func planeBox(_ plane: ARPlaneAnchor, floor: Float) -> [String: Any]? {
        let vertices = plane.geometry.boundaryVertices.map { SIMD2<Float>($0.x, $0.z) }
        guard var low = vertices.first, vertices.count >= 3 else { return nil }
        var high = low
        for v in vertices {
            low = simd_min(low, v)
            high = simd_max(high, v)
        }
        let c = (low + high) * 0.5
        let world = plane.transform * SIMD4<Float>(c.x, 0, c.y, 1)
        let axes = plane.transform.columns
        let size = high - low
        var w = size.x, d = size.y, h: Float
        var y = floor
        var axis = axes.2
        let kind: String
        if plane.alignment == .vertical {
            kind = "wall"
            axis = axes.1
            h = size.x * abs(axes.0.y) + size.y * abs(axes.2.y)
            w = size.x * hypot(axes.0.x, axes.0.z) + size.y * hypot(axes.2.x, axes.2.z)
            d = 0.06
            y = world.y - h * 0.5
        } else {
            guard plane.classification != .ceiling else { return nil }
            let above = world.y - floor
            if abs(above) <= 0.08 {
                guard plane.classification != .table, plane.classification != .seat else { return nil }
                let scale = SceneMath.floorScale(vertices, centre: c, size: size)
                w *= scale
                d *= scale
                guard min(w, d) >= 0.3 else { return nil }
                kind = "floor"
                h = 0.02
                y -= h
            } else {
                guard above > 0.08, above < 2.6 else { return nil }
                h = above
                switch plane.classification {
                case .seat: kind = "seat"
                case .table: kind = "table"
                default: kind = "obstacle"
                }
            }
        }
        guard w > 0, h > 0, d > 0 else { return nil }
        return ["kind": kind, "x": world.x, "y": y, "z": world.z, "w": w, "d": d,
                "h": h, "yaw": atan2(axis.x, axis.z)]
    }

    private static func boxes(_ anchors: [ARAnchor], origin: SIMD4<Float>, mesh: Bool) -> [[String: Any]] {
        let limit = 32
        let planes = anchors.compactMap { $0 as? ARPlaneAnchor }
        var result = planes.compactMap { planeBox($0, floor: origin.y) }
        // Losing obstacles while retaining a floor could incorrectly authorize autonomous walking.
        if result.count > limit || (result.count == limit && mesh && anchors.contains(where: { $0 is ARMeshAnchor })) {
            return Array(result.filter { $0["kind"] as? String != "floor" }.prefix(limit))
        }
        guard mesh, result.count < limit else { return result }
        // Approximate nearby mesh vertices with occupied columns; bound GPU-buffer
        // reads and avoid retaining ARFrames or Metal buffers across callbacks.
        var heights = [SceneMath.Cell: Float]()
        let nearby = anchors.compactMap { $0 as? ARMeshAnchor }.sorted {
            simd_distance_squared($0.transform.columns.3, origin) < simd_distance_squared($1.transform.columns.3, origin)
        }
        for anchor in nearby.prefix(16) {
            let vertices = anchor.geometry.vertices
            guard vertices.format == .float3, vertices.count > 0, vertices.stride >= 12,
                  vertices.offset + (vertices.count - 1) * vertices.stride + 12 <= vertices.buffer.length else { continue }
            let buffer = vertices.buffer.contents()
            for i in stride(from: 0, to: vertices.count, by: max(1, (vertices.count + 511) / 512)) {
                let p = buffer.advanced(by: vertices.offset + i * vertices.stride)
                let point = SIMD4<Float>(p.load(as: Float.self), p.load(fromByteOffset: 4, as: Float.self),
                                         p.load(fromByteOffset: 8, as: Float.self), 1)
                let world = anchor.transform * point
                let position = SIMD3<Float>(world.x, world.y, world.z)
                guard let cell = SceneMath.Cell(position, relativeTo: origin.y) else { continue }
                heights[cell] = max(world.y - origin.y, heights[cell] ?? 0)
            }
        }
        let reference = SIMD2<Float>(origin.x, origin.z)
        let nearest = heights.keys.sorted {
            simd_distance_squared($0.centre, reference) < simd_distance_squared($1.centre, reference)
        }
        let budget = limit - result.count
        if nearest.count > budget {
            // Unsent cells must not become "free" merely because the bridge is full.
            // Keep only a square in the tracked floor, centred on the placement, with
            // every corner closer than the nearest omitted column's near edge.
            let clearance = simd_distance(nearest[budget].centre, reference) - SceneMath.Cell.width * 0.71
            result = result.compactMap { box -> [String: Any]? in
                guard box["kind"] as? String == "floor" else { return box }
                guard let x = box["x"] as? Float, let z = box["z"] as? Float,
                      let w = box["w"] as? Float, let d = box["d"] as? Float,
                      let yaw = box["yaw"] as? Float else { return nil }
                let dx = reference.x - x, dz = reference.y - z
                let u = abs(dx * cos(yaw) - dz * sin(yaw))
                let v = abs(dx * sin(yaw) + dz * cos(yaw))
                let side = min(clearance * 1.41, w - 2 * u, d - 2 * v)
                guard side >= 0.3 else { return nil }
                var floor = box
                floor["x"] = reference.x
                floor["z"] = reference.y
                floor["w"] = side
                floor["d"] = side
                return floor
            }
        }
        for cell in nearest.prefix(limit - result.count) {
            let c = cell.centre
            result.append(["kind": "obstacle", "x": c.x, "y": origin.y, "z": c.y,
                           "w": SceneMath.Cell.width, "d": SceneMath.Cell.width, "h": heights[cell] ?? 0, "yaw": 0])
        }
        return result
    }
}
