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
