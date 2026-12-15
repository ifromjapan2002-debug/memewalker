import AVFoundation
import CoreImage
import UIKit

/// This mode is a mirrored 2D camera. It never supplies world transforms, depth or anchors.
/// Session changes and image conversion share a serial queue, separate from ARKit and UIKit.
final class FrontCamera: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
    struct Viewport: Equatable {
        let size: CGSize
        let orientation: AVCaptureVideoOrientation

        init?(size: CGSize, interface: UIInterfaceOrientation?) {
            guard size.width > 0, size.height > 0 else { return nil }
            self.size = size
            switch interface {
            case .portrait: orientation = .portrait
            case .portraitUpsideDown: orientation = .portraitUpsideDown
            case .landscapeLeft: orientation = .landscapeLeft
            case .landscapeRight: orientation = .landscapeRight
            default: return nil
            }
        }
    }

    private let queue = DispatchQueue(label: "mw.front", qos: .userInitiated)
    private let session = AVCaptureSession()
    private let output = AVCaptureVideoDataOutput()
    private let context = CIContext(options: [.cacheIntermediates: false])
    private let available = DispatchSemaphore(value: 1)
    private var viewport: Viewport
    private var pose = false
    private var lastPose: Double = -.infinity
    private var lastImage: Double = -.infinity
    private var active = false
    private let deliver: (FrontCamera, Viewport, CGImage, String?) -> Void
    private let failed: (FrontCamera) -> Void

    init(viewport: Viewport, deliver: @escaping (FrontCamera, Viewport, CGImage, String?) -> Void,
         failed: @escaping (FrontCamera) -> Void) {
        self.viewport = viewport
        self.deliver = deliver
        self.failed = failed
        super.init()
    }

    func start() {
        queue.async {
            guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front),
                  let input = try? AVCaptureDeviceInput(device: camera), self.session.canAddInput(input) else {
                self.reportError()
                return
            }
            self.session.addInput(input)
            if self.session.canSetSessionPreset(.hd1280x720) {
                self.session.sessionPreset = .hd1280x720
            } else if self.session.canSetSessionPreset(.medium) {
                self.session.sessionPreset = .medium
            } else {
                self.reportError()
                return
            }
            self.output.alwaysDiscardsLateVideoFrames = true
            self.output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
            guard self.session.canAddOutput(self.output) else { self.reportError(); return }
            self.session.addOutput(self.output)
            self.output.setSampleBufferDelegate(self, queue: self.queue)
            guard let connection = self.output.connection(with: .video),
                  connection.isVideoOrientationSupported, connection.isVideoMirroringSupported else {
                self.reportError()
                return
            }
            connection.videoOrientation = self.viewport.orientation
            connection.automaticallyAdjustsVideoMirroring = false
            connection.isVideoMirrored = true
            NotificationCenter.default.addObserver(self, selector: #selector(self.interrupted(_:)),
                                                   name: AVCaptureSession.runtimeErrorNotification, object: self.session)
            NotificationCenter.default.addObserver(self, selector: #selector(self.interrupted(_:)),
                                                   name: AVCaptureSession.wasInterruptedNotification, object: self.session)
            self.session.startRunning()
            self.active = self.session.isRunning
            if !self.active { self.reportError() }
        }
    }

    @objc private func interrupted(_ notification: Notification) { reportError() }

    private func reportError() {
        DispatchQueue.main.async { self.failed(self) }
    }

    func setViewport(_ viewport: Viewport) {
        queue.async {
            guard self.viewport != viewport else { return }
            self.viewport = viewport
            self.output.connection(with: .video)?.videoOrientation = viewport.orientation
        }
    }

    func requestPose(_ enabled: Bool) {
        queue.async { self.pose = enabled }
    }

    func stop(_ completion: @escaping () -> Void) {
        queue.async {
            self.active = false
            NotificationCenter.default.removeObserver(self)
            self.output.setSampleBufferDelegate(nil, queue: nil)
            if self.session.isRunning { self.session.stopRunning() }
            DispatchQueue.main.async { completion() }
        }
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer,
                       from connection: AVCaptureConnection) {
        let time = CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds
        guard active, time.isFinite, time - lastImage >= 0.032,
              let buffer = CMSampleBufferGetImageBuffer(sampleBuffer),
              available.wait(timeout: .now()) == .success else { return }
        lastImage = time
        let area = viewport
        let camera = CIImage(cvPixelBuffer: buffer)
        let bounds = camera.extent
        let scale = min(bounds.width / area.size.width, bounds.height / area.size.height)
        let w = max(1, (area.size.width * scale).rounded(.down))
        let h = max(1, (area.size.height * scale).rounded(.down))
        let crop = CGRect(x: ((bounds.width - w) / 2).rounded(.down),
                          y: ((bounds.height - h) / 2).rounded(.down), width: w, height: h)
        let visible = camera.cropped(to: crop).transformed(by: CGAffineTransform(translationX: -crop.minX, y: -crop.minY))
        guard let image = context.createCGImage(visible, from: visible.extent) else {
            available.signal()
            return
        }
        // Use the exact same mirrored, upright crop for preview, saved photo and pose.
        var jpeg: String?
        if pose && time - lastPose >= 0.14 {
            lastPose = time
            let s = min(1, 480 / max(w, h))
            let small = visible.transformed(by: CGAffineTransform(scaleX: s, y: s))
            jpeg = context.jpegRepresentation(of: small, colorSpace: CGColorSpaceCreateDeviceRGB(),
                                              options: [:])?.base64EncodedString()
        }
        DispatchQueue.main.async { [jpeg] in
            defer { self.available.signal() }
            self.deliver(self, area, image, jpeg)
        }
    }
}
