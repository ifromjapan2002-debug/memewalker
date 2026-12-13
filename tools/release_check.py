"""Read-only sanity checks for Meme Walker development builds (Python 3.10+)."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import plistlib
import re
import struct
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parents[1]
HASHES = {
    "pose": "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a",
    "vision_wasm_internal": "f00ec4731faa23b3e714d00e88d4d10e2df5c0a427d3a2b4ae6e3526fdd14ef7",
    "vision_wasm_nosimd_internal": "3821ea9b1f7fb8c549ef2a064ef5c85750bf375c545a49fd6eea0df44a95f1f4",
}
AMMO = "16be07b989963bddebfef66eab28a4387536eb37014d9df1531dab380bd96a93"


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def metadata():
    info = plistlib.loads((ROOT / "ios/Info.plist").read_bytes())
    for key in ["NSCameraUsageDescription", "NSPhotoLibraryAddUsageDescription"]:
        require(info.get(key), "Missing " + key)
    privacy = plistlib.loads((ROOT / "ios/PrivacyInfo.xcprivacy").read_bytes())
    require(privacy.get("NSPrivacyTracking") is False, "Review tracking declaration")
    icon = (ROOT / "branding/AppIcon.png").read_bytes()
    require(icon[:8] == b"\x89PNG\r\n\x1a\n" and
            struct.unpack_from(">IIBB", icon, 16) == (1024, 1024, 8, 2),
            "Expected a 1024 x 1024 RGB PNG")
    ref = ROOT / "ios/Assets.xcassets/AppIcon.appiconset/AppIcon.png"
    require(ref.read_bytes() == icon, "iOS icon not linked to branding/AppIcon.png")
    manifest = ET.parse(ROOT / "android/app/src/main/AndroidManifest.xml")
    permissions = {p.get("{http://schemas.android.com/apk/res/android}name")
                   for p in manifest.findall("uses-permission")}
    require(permissions == {"android.permission.CAMERA"},
            f"Review Android source permissions: {permissions}")
    gradle = (ROOT / "android/app/build.gradle").read_text(encoding="utf8")
    target = re.search(r"\btargetSdk\s+(\d+)", gradle)
    require(target and int(target[1]) >= 36, "Review Play targetSdk")
    notices = (ROOT / "THIRD_PARTY_NOTICES.md").read_text(encoding="utf8")
    deps = json.loads((ROOT / "runtime/package.json").read_bytes())["dependencies"]
    for name, version in deps.items():
        require(name.split("/")[-1] in notices and version in notices,
                f"Review license coverage: {name}@{version}")
    require(HASHES["pose"] in notices, "Review model attribution")
    print("OK  Source metadata, icon, permissions and direct dependency notice references")


def assets(read):
    html = read("index.html")
    require(b"Content-Security-Policy" in html and b"app.js" in html, "Missing CSP or app.js")
    require(read("app.css"), "Missing CSS")
    js = read("app.js")
    for marker in (b"THIRD_PARTY_NOTICES", b"Privacy", b"Terms", HASHES["pose"].encode(),
                   b"Copyright (c) 2019-2025 pixiv", b"Apache License"):
        require(marker in js, f"Missing notice marker: {marker!r}")
    ammo = re.search(rb'atob\("([a-zA-Z0-9/+=]+)"\)', read("ammo.wasm.js"))
    require(ammo and hashlib.sha256(base64.b64decode(ammo[1], validate=True)).hexdigest() == AMMO,
            "Ammo WASM mismatch")
    for name, digest in HASHES.items():
        if name.startswith("vision"):
            require(read(f"studio/{name}.js"), "Missing MediaPipe loader")
        source = read(f"studio/{name}.bytes.js")
        hasher = hashlib.sha256()
        for match in re.finditer(rb'self\.__mwBinary\("([^"]+)"\)', source):
            hasher.update(base64.b64decode(match[1], validate=True))
        require(hasher.hexdigest() == digest, f"MediaPipe binary mismatch: {name}")


def arm64(data):
    require(data[:6] == b"\x7fELF\x02\x01", "Expected little-endian ELF64")
    start = struct.unpack_from("<Q", data, 32)[0]
    size, count = struct.unpack_from("<HH", data, 54)
    alignment = []
    for i in range(count):
        offset = start + i * size
        if struct.unpack_from("<I", data, offset)[0] == 1:  # PT_LOAD
            alignment.append(struct.unpack_from("<Q", data, offset + 48)[0])
    require(alignment and min(alignment) >= 16384, "Check 16 KiB ELF alignment")


def archive(path):
    with zipfile.ZipFile(path) as package:
        names = package.namelist()
        require(len(names) == len(set(names)), "Duplicate entries")
        if path.suffix == ".ipa":
            plist = next((n for n in names if re.fullmatch(r"Payload/[^/]+\.app/Info.plist", n)), None)
            require(plist, "Missing app Info.plist")
            base = plist.removesuffix("Info.plist")
            info = plistlib.loads(package.read(plist))
            require(base + info["CFBundleExecutable"] in names, "Missing iOS executable")
            require(base + "Assets.car" in names, "Missing compiled assets")
            require(base + "PrivacyInfo.xcprivacy" in names, "Missing privacy manifest")
            root = base + "dist/"
        elif path.suffix in (".apk", ".aab"):
            base = "base/" if path.suffix == ".aab" else ""
            root = base + "assets/"
            libs = [n for n in names if n.startswith(base + "lib/arm64-v8a/") and n.endswith(".so")]
            require(any(n.endswith("/libarcore_sdk_jni.so") for n in libs), "Missing ARCore arm64")
            for lib in libs:
                arm64(package.read(lib))
        else:
            raise ValueError("Expected .ipa, .apk or .aab")
        assets(lambda file: package.read(root + file))
        print("OK  Packaged app resources:", path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", action="store_true", help="Check the generated dist/ directory")
    parser.add_argument("packages", nargs="*", type=Path, help="Optional IPA/APK/AAB paths")
    args = parser.parse_args()
    metadata()
    if args.dist:
        assets(lambda name: (ROOT / "dist" / name).read_bytes())
        print("OK  Local assets, license markers, Ammo and MediaPipe SHA-256")
    for path in args.packages:
        archive(path)
    print("Static checks only. Signing, store compliance and device behavior require separate review.")
