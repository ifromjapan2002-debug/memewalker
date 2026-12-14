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

for invalid: Float in [.nan, .infinity, -.infinity, -1, 0, 0.08, 16.01, 66] {
    precondition(SceneMath.millimetres(invalid, confidence: 2) == 0)
}
precondition(SceneMath.millimetres(0.354, confidence: 0) == 0)
precondition(SceneMath.millimetres(1.2346, confidence: 1) == UInt16(1235).littleEndian)
precondition(SceneMath.millimetres(16, confidence: 2) == UInt16(16000).littleEndian)
for invalid: Double in [.nan, .infinity, -.infinity, -0.0001, 1, 1.2] {
    precondition(SceneMath.sample(invalid, count: 256) == nil)
}
precondition(SceneMath.sample(0.99999, count: 256) == 255)
precondition(SceneMath.sample(0, count: 192) == 0)
precondition(SceneMath.sample(0.5, count: 0) == nil)
precondition(SceneMath.Cell(SIMD3(-0.01, -0.9, 0.01), relativeTo: -1.0)?.centre == SIMD2<Float>(-0.11, 0.11))
precondition(SceneMath.Cell(SIMD3(1, -0.98, 1), relativeTo: -1.0) == nil)
precondition(SceneMath.Cell(SIMD3(Float.nan, 1, 1), relativeTo: 0) == nil)
precondition(SceneMath.Cell(SIMD3(1, 3, 1), relativeTo: 0) == nil)
print("Meme Walker Swift depth units, invalid samples and collision-grid checks passed")

let diamond = [SIMD2<Float>(3, 1), SIMD2<Float>(4, 0), SIMD2<Float>(3, -1), SIMD2<Float>(2, 0)]
precondition(SceneMath.floorScale(diamond, centre: SIMD2(3, 0), size: SIMD2(2, 2)) == 0.5)
precondition(SceneMath.floorScale(diamond.reversed(), centre: SIMD2(3, 0), size: SIMD2(2, 2)) == 0.5)
precondition(SceneMath.floorScale(diamond, centre: SIMD2(3, 2), size: SIMD2(2, 2)) == 0)
print("Meme Walker Swift conservative floor-boundary checks passed")
