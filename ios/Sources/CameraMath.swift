// Platform-independent conversion between ARKit's calibrated camera and the WebGL renderer.
// All transforms are column-major. Camera looks down -Z. Do not re-orient the X/Y axes here;
// ARCamera.viewMatrix(for:) already applies the interface orientation.
enum CameraMath {
    static let near: Float = 0.01
    static let far: Float = 200

    static func columns(_ x: SIMD4<Float>, _ y: SIMD4<Float>,
                        _ z: SIMD4<Float>, _ w: SIMD4<Float>) -> [Float] {
        [x.x, x.y, x.z, x.w, y.x, y.y, y.z, y.w,
         z.x, z.y, z.z, z.w, w.x, w.y, w.z, w.w]
    }

    static func projection(_ x: SIMD4<Float>, _ y: SIMD4<Float>,
                           _ z: SIMD4<Float>, _ w: SIMD4<Float>) -> [Float] {
        var depth = z, translation = w
        depth.z = -(far + near) / (far - near)
        depth.w = -1
        translation.z = -(2 * far * near) / (far - near)
        translation.w = 0
        return columns(x, y, depth, translation)
    }
}

enum ResourcePath {
    static func relative(_ path: String) -> String? {
        guard path.first == "/", !path.contains("\\"), !path.contains("%"), !path.contains("\0") else { return nil }
        let relative = path.dropFirst()
        let parts = relative.split(separator: "/", omittingEmptySubsequences: false)
        guard !parts.isEmpty, parts.allSatisfy({ !$0.isEmpty && $0 != ".." && $0 != "." }) else { return nil }
        return String(relative)
    }
}

// ARKit depth is axial distance in metres, not radial range or a WebGL depth value.
// Reject holes, noisy samples and invalid display-transform coordinates (do not stretch edges).
enum SceneMath {
    static func millimetres(_ z: Float, confidence: UInt8) -> UInt16 {
        guard confidence >= 1, z.isFinite, z >= 0.10, z <= 16 else { return 0 }
        return UInt16((z * 1000).rounded()).littleEndian
    }

    static func sample(_ unit: Double, count: Int) -> Int? {
        guard unit >= 0, unit < 1, count > 0 else { return nil }
        return Int(unit * Double(count))
    }

    /// Apply the inverse AR display transform to destination pixel centres.
    /// Plane strides are byte counts and may include independent row padding.
    static func grid(width: Int, height: Int, bytes: UnsafeRawBufferPointer, row: Int,
                     quality: UnsafeRawBufferPointer?, qualityRow: Int, cols: Int, rows: Int,
                     origin: SIMD2<Double>, right: SIMD2<Double>, down: SIMD2<Double>) -> [UInt16]? {
        guard width > 0, height > 0, cols > 0, rows > 0, row / 4 >= width,
              bytes.count / row >= height else { return nil }
        if let quality, qualityRow < width || quality.count / qualityRow < height { return nil }
        var result = [UInt16](repeating: 0, count: cols * rows)
        for y in 0..<rows {
            let line = origin + down * ((Double(y) + 0.5) / Double(rows))
            for x in 0..<cols {
                let uv = line + right * ((Double(x) + 0.5) / Double(cols))
                guard let i = sample(uv.x, count: width), let j = sample(uv.y, count: height) else { continue }
                let level = quality?[j * qualityRow + i] ?? 1
                let z = bytes.loadUnaligned(fromByteOffset: j * row + i * 4, as: Float.self)
                result[y * cols + x] = millimetres(z, confidence: level)
            }
        }
        return result
    }

    // Vertical columns are a collision approximation only. Never draw them as a depth mask.
    struct Cell: Hashable {
        static let width: Float = 0.22
        let x: Int
        let z: Int
        init?(_ point: SIMD3<Float>, relativeTo floor: Float) {
            guard point.y > floor + 0.09, point.y < floor + 2.4,
                  abs(point.x) < 1000, abs(point.z) < 1000 else { return nil }
            x = Int((point.x / Self.width).rounded(.down))
            z = Int((point.z / Self.width).rounded(.down))
        }
        var centre: SIMD2<Float> {
            SIMD2((Float(x) + 0.5) * Self.width, (Float(z) + 0.5) * Self.width)
        }
    }
}

extension SceneMath {
    // The full bounding rectangle can cross untracked parts of a room. Fit the
    // floor inside all polygon half-planes, or reject it if the centre is outside.
    static func floorScale(_ polygon: [SIMD2<Float>], centre: SIMD2<Float>, size: SIMD2<Float>) -> Float {
        guard polygon.count >= 3, var previous = polygon.last else { return 0 }
        var scale: Float = 1
        var sign: Float = 0
        previous -= centre
        for point in polygon {
            let current = point - centre
            let edge = current - previous
            let distance = edge.y * previous.x - edge.x * previous.y
            let support = (abs(edge.y) * size.x + abs(edge.x) * size.y) * 0.5
            if support > 0 {
                guard distance.isFinite, distance != 0, distance * sign >= 0 else { return 0 }
                scale = min(scale, abs(distance) / support)
                sign = distance
            }
            previous = current
        }
        return sign == 0 ? 0 : scale
    }
}
