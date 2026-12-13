"""Check the debug APK against the current shared renderer and SDK configuration.

Run after :app:assembleDebug with ANDROID_HOME pointing at the Android SDK.
"""
import hashlib
import os
from pathlib import Path
import re
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parent
APK = ROOT / 'app/build/outputs/apk/debug/app-debug.apk'
DIST = ROOT.parent / 'dist'
TOOLS = Path(os.environ['ANDROID_HOME']) / 'build-tools/35.0.0'


def run(tool, *args):
    suffix = '.bat' if tool == 'apksigner' else '.exe'
    binary = TOOLS / (tool + (suffix if os.name == 'nt' else ''))
    return subprocess.check_output([str(binary), *args, str(APK)]).decode('utf-8')


def check(condition, message):
    if not condition:
        raise SystemExit(message)


with zipfile.ZipFile(APK) as package:
    files = {file.relative_to(DIST).as_posix(): file
             for file in DIST.rglob('*') if file.is_file()}
    check({'app.js', 'app.css', 'index.html', 'ammo.wasm.js', 'studio/pose.bytes.js',
           'studio/vision_wasm_internal.bytes.js', 'studio/vision_wasm_nosimd_internal.bytes.js'}
          <= files.keys(), 'Incomplete shared runtime')
    check({name[7:] for name in package.namelist() if name.startswith('assets/')} == files.keys(),
          'APK assets differ from dist/')
    for name, source in files.items():
        check(package.read('assets/' + name) == source.read_bytes(), f'Mismatched asset: {name}')
    check('lib/arm64-v8a/libarcore_sdk_jni.so' in package.namelist(), 'Missing ARCore JNI')
    check(package.testzip() is None, 'Invalid APK CRC')
    print('Verified', len(files), 'local assets and ARCore library')

manifest = run('aapt', 'dump', 'badging')
check(set(re.findall(r"uses-permission[^:]*: name='([^']+)'", manifest)) == {'android.permission.CAMERA'},
      'Unexpected permission set')
for field in ("package: name='com.memewalker.astra'", "sdkVersion:'29'", "targetSdkVersion:'36'",
              "launchable-activity: name='com.memewalker.astra.MainActivity'",
              "uses-feature: name='android.hardware.camera.ar'"):
    check(field in manifest, f'Manifest mismatch: {field}')
run('zipalign', '-c', '-P', '16', '4')
print(run('apksigner', 'verify', '--verbose').strip())
print(hashlib.sha256(APK.read_bytes()).hexdigest(), APK.name)
