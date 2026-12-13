// From the repository root:
// swiftc ios/Sources/CameraMath.swift ios/Tests/main.swift -o /tmp/mw-tests && /tmp/mw-tests
let x = SIMD4<Float>(1.456, 0, 0, 0)
let y = SIMD4<Float>(0, 1.815, 0, 0)
let z = SIMD4<Float>(0.001, -0.002, 0.00005, -1)
let w = SIMD4<Float>(0, 0, 0.0100005, 0)
let projection = CameraMath.projection(x, y, z, w)
let original = CameraMath.columns(x, y, z, w)
precondition(projection.count == 16)
for i in 0..<16 where i != 10 && i != 14 { precondition(projection[i] == original[i]) }
func ndc(_ distance: Float) -> Float {
    (-projection[10] * distance + projection[14]) / (-projection[11] * distance + projection[15])
}
precondition(abs(ndc(CameraMath.near) + 1) < 0.00001)
precondition(abs(ndc(CameraMath.far) - 1) < 0.00001)
precondition(ndc(0.25) < ndc(1.7) && ndc(1.7) < ndc(4))
let anchor = CameraMath.columns(x, y, z, SIMD4<Float>(0.4, 0.1, -1, 1))
precondition(Array(anchor[12...]) == [0.4, 0.1, -1, 1])
for path in ["", "/", "//", "/../private.js", "/foo/./index.html", "/%2e%2e/data.js",
             "app.js", "/foo//bar", "/foo\\bar", "/bad\0.js"] {
    precondition(ResourcePath.relative(path) == nil, "Unexpected path \(path)")
}
for path in ["/index.html", "/app.js", "/ammo.wasm.js", "/studio/pose.bytes.js"] {
    precondition(ResourcePath.relative(path) == String(path.dropFirst()))
}
print("Meme Walker Swift projection, anchor and resource-path checks passed")
