import UIKit
import ReplayKit
import Photos

// Photo capture composites the same transparent WebGL pass, excluding the control surface.
// ReplayKit records the whole app, including any visible controls, without microphone audio.
@MainActor
final class Capture: NSObject, RPScreenRecorderDelegate {
    var notify: ((String, Bool?) -> Void)?
    private let recorder = RPScreenRecorder.shared()
    private var busy = false
    private var stopRequested = false
    private var savingPhoto = false
    var videoLocked: Bool { busy || recorder.isRecording }
    var switchLocked: Bool { savingPhoto || videoLocked }

    override init() {
        super.init()
        recorder.delegate = self
    }

    private func requestPermission(_ action: @escaping () -> Void) {
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { [weak self] status in
            DispatchQueue.main.async {
                guard let self else { return }
                if status == .authorized || status == .limited {
                    action()
                } else {
                    self.savingPhoto = false
                    self.busy = false
                    self.notify?("写真の追加が許可されていません。「設定」で許可してください。", self.recorder.isRecording)
                }
            }
        }
    }

    func photo(camera: UIImage, overlay: String, split: Bool) {
        guard !switchLocked else { return }
        let prefix = "data:image/png;base64,"
        guard camera.size.width > 0, camera.size.height > 0,
              overlay.hasPrefix(prefix), overlay.utf8.count <= 32 * 1024 * 1024,
              let bytes = Data(base64Encoded: String(overlay.dropFirst(prefix.count))),
              let model = UIImage(data: bytes), model.size.width * model.size.height <= 16_777_216 else {
            notify?("画像を取得できませんでした。描画解像度を下げてお試しください。", nil)
            return
        }
        savingPhoto = true
        let format = UIGraphicsImageRendererFormat()
        format.scale = camera.scale
        format.opaque = true
        let rect = CGRect(origin: .zero, size: camera.size)
        let image = UIGraphicsImageRenderer(size: camera.size, format: format).image { _ in
            if split {
                let left = CGRect(x: 0, y: 0, width: rect.width / 2, height: rect.height)
                camera.draw(in: left)
                camera.draw(in: left.offsetBy(dx: left.width, dy: 0))
            } else {
                camera.draw(in: rect)
            }
            model.draw(in: rect)
        }
        requestPermission { [weak self] in
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.creationRequestForAsset(from: image)
            }) { success, error in
                DispatchQueue.main.async {
                    self?.savingPhoto = false
                    self?.notify?(success ? "写真を保存しました。" : error?.localizedDescription ?? "写真の保存に失敗しました。", nil)
                }
            }
        }
    }

    func stopIfActive() {
        if recorder.isRecording || busy { video(enabled: false) }
    }

    func video(enabled: Bool) {
        if busy {
            if !enabled { stopRequested = true }
            return
        }
        guard recorder.isRecording != enabled else {
            notify?(enabled ? "録画中" : "録画停止中", enabled)
            return
        }
        if enabled {
            guard recorder.isAvailable, !savingPhoto else {
                notify?("録画を開始できません。画面収録の制限や他の処理を確認してください。", false)
                return
            }
            busy = true
            stopRequested = false
            requestPermission { [weak self] in
                guard let self else { return }
                guard !self.stopRequested else {
                    self.busy = false
                    self.notify?("録画を中止しました。", false)
                    return
                }
                self.recorder.isMicrophoneEnabled = false
                self.recorder.isCameraEnabled = false
                self.recorder.startRecording { error in
                    DispatchQueue.main.async {
                        self.busy = false
                        let active = self.recorder.isRecording
                        self.notify?(error?.localizedDescription ?? (active ? "録画を開始しました。" : "録画を開始できませんでした。"), active)
                        if active && self.stopRequested { self.video(enabled: false) }
                    }
                }
            }
        } else {
            busy = true
            let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".mp4")
            recorder.stopRecording(withOutput: file) { [weak self] error in
                DispatchQueue.main.async {
                    guard let self else { Self.discard(file); return }
                    if let error {
                        Self.discard(file)
                        self.busy = false
                        self.notify?(error.localizedDescription, self.recorder.isRecording)
                        return
                    }
                    self.notify?("動画を保存中です。", false)
                    PHPhotoLibrary.shared().performChanges({
                        PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: file)
                    }) { saved, failure in
                        DispatchQueue.main.async {
                            Self.discard(file)
                            self.busy = false
                            self.notify?(saved ? "動画を保存しました。" : failure?.localizedDescription ?? "動画の保存に失敗しました。", false)
                        }
                    }
                }
            }
        }
    }

    nonisolated func screenRecorder(_ screenRecorder: RPScreenRecorder, didStopRecordingWith previewViewController: RPPreviewViewController?,
                        error: Error?) {
        // ReplayKit may call this delegate on a background thread.
        let message = error?.localizedDescription ?? "録画が中断されました。"
        DispatchQueue.main.async { [weak self] in
            self?.busy = false
            self?.notify?(message, false)
        }
    }

    func share(json: String?, base64: String?, name: String, from controller: UIViewController) {
        guard controller.presentedViewController == nil else { return }
        let bytes: Data
        let filename: String
        let basename = (name as NSString).lastPathComponent
        if let base64, (basename.hasSuffix(".vrma") || basename.hasSuffix(".vrm")),
           base64.utf8.count <= (basename.hasSuffix(".vrm") ? 32 : 8) * 1024 * 1024,
           let binary = Data(base64Encoded: base64), binary.count >= 20,
           binary.starts(with: [0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]) {
            bytes = binary
            filename = basename
        } else if let json, json.utf8.count <= 32 * 1024 * 1024,
                  let data = json.data(using: .utf8),
                  (try? JSONSerialization.jsonObject(with: data)) != nil {
            bytes = data
            filename = (basename.hasSuffix(".mwpose") || basename.hasSuffix(".json")) ? basename : "motion.mwpose"
        } else {
            notify?("データを書き出せませんでした。", nil)
            return
        }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let url = dir.appendingPathComponent(filename)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try bytes.write(to: url, options: .atomic)
        } catch {
            Self.discard(dir)
            notify?(error.localizedDescription, nil)
            return
        }
        let share = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        share.completionWithItemsHandler = { _, _, _, _ in
            DispatchQueue.main.async { Self.discard(dir) }
        }
        share.popoverPresentationController?.sourceView = controller.view
        share.popoverPresentationController?.sourceRect = controller.view.bounds
        controller.present(share, animated: true)
    }

    private static func discard(_ url: URL) { try? FileManager.default.removeItem(at: url) }
}
