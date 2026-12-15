import UIKit
import ARKit
import SceneKit
import simd
import WebKit
import AVFoundation
import CoreImage
import GameController

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let ws = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: ws)
        window.rootViewController = WalkerController()
        window.makeKeyAndVisible()
        self.window = window
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        (window?.rootViewController as? WalkerController)?.suspend()
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        (window?.rootViewController as? WalkerController)?.resumeIfNeeded()
    }
}

// Use a single ARSession but draw its actual camera image into both eye rectangles.
// Replicating the ARSCNView's GPU layer can leave the second eye black.
final class CameraContainer: UIView {
    let camera = ARSCNView(frame: .zero)
    let selfie = UIImageView()
    private let eyes = UIView(frame: .zero)
    private let left = CALayer()
    private let right = CALayer()
    private let imageContext = CIContext(options: [.cacheIntermediates: false])
    var split = false {
        didSet {
            eyes.isHidden = !split
            if !split { left.contents = nil; right.contents = nil }
            setNeedsLayout()
        }
    }
    var eyeSize: CGSize {
        CGSize(width: max(1, floor(bounds.width / 2)), height: max(1, bounds.height))
    }

    override init(frame: CGRect) {
        super.init(frame: frame)
        clipsToBounds = true
        addSubview(camera)
        selfie.isHidden = true
        selfie.backgroundColor = .black
        addSubview(selfie)
        eyes.backgroundColor = .black
        eyes.isUserInteractionEnabled = false
        eyes.isHidden = true
        addSubview(eyes)
        for eye in [left, right] {
            eye.contentsGravity = .resize
            eye.masksToBounds = true
            eyes.layer.addSublayer(eye)
        }
    }
    required init?(coder: NSCoder) { fatalError("Storyboard not used") }

    override func layoutSubviews() {
        super.layoutSubviews()
        camera.frame = bounds
        selfie.frame = bounds
        eyes.frame = bounds
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        left.frame = CGRect(origin: .zero, size: eyeSize)
        right.frame = CGRect(x: bounds.width - eyeSize.width, y: 0,
                             width: eyeSize.width, height: eyeSize.height)
        CATransaction.commit()
    }

    // ARKit's transform uses normalized top-left image coordinates. Core Image
    // uses bottom-left pixels; convert both sides before cropping the eye image.
    func drawEyes(_ frame: ARFrame, orientation: UIInterfaceOrientation) -> Bool {
        guard split, bounds.width > bounds.height else { return false }
        let viewport = eyeSize
        let scale = min(1.0, 640.0 / max(viewport.width, viewport.height))
        let w = max(1, (viewport.width * scale).rounded())
        let h = max(1, (viewport.height * scale).rounded())
        let image = CIImage(cvPixelBuffer: frame.capturedImage)
        let source = image.extent
        guard source.width > 0, source.height > 0 else { return false }
        let normalize = CGAffineTransform(a: 1/source.width, b: 0, c: 0,
                                          d: -1/source.height, tx: 0, ty: 1)
        let pixels = CGAffineTransform(a: w, b: 0, c: 0, d: -h, tx: 0, ty: h)
        let fitted = image.transformed(by: normalize)
            .transformed(by: frame.displayTransform(for: orientation, viewportSize: viewport))
            .transformed(by: pixels)
        guard let output = imageContext.createCGImage(fitted, from: CGRect(x: 0, y: 0, width: w, height: h)) else {
            return false
        }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        left.contents = output
        right.contents = output
        CATransaction.commit()
        return true
    }
}

final class WalkerController: UIViewController, ARSessionDelegate {
    private let preview = CameraContainer(frame: .zero)
    private var ar: ARSCNView { preview.camera }
    private var web: WKWebView!
    private let capture = Capture()
    private var geometry = WorldGeometry()
    private var front: FrontCamera?
    private var stoppingFront = false
    private var waitingForRecording = false
    private var lastCameraImage: CFTimeInterval = 0
    private var selfieVisible: Bool { front != nil && preview.selfie.image != nil }
    private var canCapture: Bool {
        ready && !analysis && !preview.split && !stoppingFront && !waitingForRecording &&
        view.window?.windowScene?.activationState == .foregroundActive &&
        (running || selfieVisible) && lastCameraImage > 0 && CACurrentMediaTime() - lastCameraImage < 1
    }
    private var poseRequested = false
    private var poseInFlight = false
    private var viewport: FrontCamera.Viewport? {
        FrontCamera.Viewport(size: preview.bounds.size, interface: view.window?.windowScene?.interfaceOrientation)
    }
    private var ready = false
    private var analysis = false
    private var running = false
    private var pendingReset = false
    private var requestingAccess = false
    private var anchor: ARAnchor?
    private var placement = 0
    private var frameInFlight = false
    private var lastTime: TimeInterval = 0
    private var frameCount = 0
    private var lastInfo = ""
    private var limitedCount = 0
    private var normal = false
    private var lastEyeFrame: TimeInterval = 0
    private var controllerClock: CADisplayLink?
    private var gameButtons = Set<String>()
    private var lastPadTime: CFTimeInterval = 0
    private var padActive = false
    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        ar.scene = SCNScene()
        ar.session.delegate = self
        ar.session.delegateQueue = .main
        ar.preferredFramesPerSecond = 60

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleHandler(), forURLScheme: "meme")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default()
        config.userContentController.add(Bridge(self), name: "mw")
        let web = WKWebView(frame: .zero, configuration: config)
        self.web = web
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.scrollView.isScrollEnabled = false
        web.navigationDelegate = self
        web.uiDelegate = self
        for subview in [preview as UIView, web as UIView] {
            view.addSubview(subview)
            subview.translatesAutoresizingMaskIntoConstraints = false
            NSLayoutConstraint.activate([
                subview.topAnchor.constraint(equalTo: view.topAnchor),
                subview.bottomAnchor.constraint(equalTo: view.bottomAnchor),
                subview.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                subview.trailingAnchor.constraint(equalTo: view.trailingAnchor)
            ])
        }
        capture.notify = { [weak self] message, recording in
            guard let self else { return }
            self.event(message, recording: recording)
            if self.waitingForRecording && !self.capture.videoLocked {
                self.waitingForRecording = false
                self.resumeIfNeeded()
            }
        }
        loadRenderer()
        let clock = CADisplayLink(target: self, selector: #selector(pollController(_:)))
        clock.preferredFramesPerSecond = 30
        clock.add(to: .main, forMode: .common)
        controllerClock = clock
    }

    @objc private func pollController(_ clock: CADisplayLink) {
        guard ready, view.window?.windowScene?.activationState == .foregroundActive,
              presentedViewController == nil else {
            if padActive {
                padActive = false
                send("controller", ["connected": false])
            }
            gameButtons.removeAll()
            return
        }
        guard let pad = GCController.controllers().compactMap({ $0.extendedGamepad }).first else {
            if padActive {
                padActive = false
                send("controller", ["connected": false])
            }
            gameButtons.removeAll()
            return
        }
        let buttons: [(String, GCControllerButtonInput)] = [
            ("south",pad.buttonA), ("east",pad.buttonB), ("west",pad.buttonX), ("north",pad.buttonY),
            ("left",pad.leftShoulder), ("right",pad.rightShoulder), ("menu",pad.buttonMenu)
        ]
        let current = Set(buttons.filter { $0.1.isPressed }.map { $0.0 })
        let pressed = current.subtracting(gameButtons)
        gameButtons = current
        let sx = pad.leftThumbstick.xAxis.value
        let sy = pad.leftThumbstick.yAxis.value
        let x = abs(sx) > 0.12 ? sx : pad.dpad.xAxis.value
        let y = abs(sy) > 0.12 ? sy : pad.dpad.yAxis.value
        if !padActive || !pressed.isEmpty || clock.timestamp-lastPadTime >= 1.0/15.0 {
            padActive = true
            lastPadTime = clock.timestamp
            var state: [String: Any] = ["connected": true, "x": x, "y": -y]
            if pressed.isEmpty { send("controller", state) }
            else {
                for key in pressed.sorted() {
                    state["button"] = key
                    send("controller", state)
                }
            }
        }
    }

    func loadRenderer() {
        ready = false
        gameButtons.removeAll()
        padActive = false
        analysis = false
        preview.split = false
        geometry.request(false)
        web.load(URLRequest(url: BundleHandler.startPage))
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        resumeIfNeeded()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        if let front, let viewport { front.setViewport(viewport) }
    }

    func suspend() {
        UIApplication.shared.isIdleTimerDisabled = false
        if padActive { send("controller", ["connected": false]); padActive = false }
        gameButtons.removeAll()
        if preview.split { setGoggles(false) }
        ar.session.pause()
        running = false
        normal = false
        lastCameraImage = 0
        capture.stopIfActive()
        if front != nil { stopFront("内カメラを停止しました。") }
    }

    func resumeIfNeeded() {
        guard ready, !analysis, !running, !requestingAccess, front == nil, !stoppingFront, !waitingForRecording,
              view.window?.windowScene?.activationState == .foregroundActive else { return }
        guard ARWorldTrackingConfiguration.isSupported else {
            event("ARKitの世界追跡に対応したiPhoneが必要です。")
            return
        }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .notDetermined:
            requestingAccess = true
            AVCaptureDevice.requestAccess(for: .video) { [weak self] _ in
                DispatchQueue.main.async {
                    self?.requestingAccess = false
                    self?.resumeIfNeeded()
                }
            }
            return
        case .authorized: break
        default:
            event("「設定」からMeme Walkerのカメラへのアクセスを許可してください。")
            return
        }
        let configuration = ARWorldTrackingConfiguration()
        configuration.worldAlignment = .gravity
        configuration.planeDetection = [.horizontal]
        configuration.environmentTexturing = .none
        configuration.isLightEstimationEnabled = true
        geometry.configure(configuration)
        let options: ARSession.RunOptions = pendingReset ? [.resetTracking, .removeExistingAnchors] : []
        lastTime = 0
        lastCameraImage = 0
        frameCount = 0
        normal = false
        pendingReset = false
        UIApplication.shared.isIdleTimerDisabled = true
        running = true
        ar.session.run(configuration, options: options)
    }

    func receive(_ command: [String: Any]) {
        guard let type = command["type"] as? String else { return }
        switch type {
        case "ready":
            ready = true
            resumeIfNeeded()
        case "pause":
            analysis = true
            suspend()
        case "resume":
            analysis = false
            resumeIfNeeded()
        case "selfie":
            switchCamera(command["enabled"] as? Bool == true)
        case "pose":
            poseRequested = selfieVisible && command["enabled"] as? Bool == true
            front?.requestPose(poseRequested)
        case "depth":
            let enabled = command["enabled"] as? Bool == true
            guard !enabled || (front == nil && !stoppingFront) else {
                event("内カメラでは深度を使用できません。")
                return
            }
            guard enabled != geometry.enabled else { return }
            geometry.request(enabled)
            // ARSession.run without reset options preserves the fixed world anchor.
            if running {
                running = false
                resumeIfNeeded()
            }
        case "reset":
            guard front == nil, !stoppingFront, !preview.split else { return }
            anchor = nil
            pendingReset = true
            limitedCount = 0
            running = false
            resumeIfNeeded()
            event("追跡をリセットしました。床や机を映してください。")
        case "place":
            guard front == nil, !stoppingFront, !preview.split else { return }
            let x = (command["x"] as? NSNumber)?.doubleValue ?? 0.5
            let y = (command["y"] as? NSNumber)?.doubleValue ?? 0.5
            guard (0...1).contains(x), (0...1).contains(y) else { return }
            place(at: CGPoint(x: ar.bounds.width * CGFloat(x), y: ar.bounds.height * CGFloat(y)),
                  estimated: command["estimated"] as? Bool == true)
        case "goggles":
            setGoggles(command["enabled"] as? Bool == true)
        case "photo":
            guard canCapture, let png = command["overlay"] as? String,
                  let image = running ? ar.snapshot() : preview.selfie.image else {
                event("カメラ映像を表示してから撮影してください。")
                return
            }
            capture.photo(camera: image, overlay: png, split: false)
        case "video":
            let enabled = command["enabled"] as? Bool == true
            guard !enabled || canCapture else {
                event("通常のカメラ表示で録画を開始してください。", recording: false)
                return
            }
            capture.video(enabled: enabled)
        case "export":
            guard let name = command["name"] as? String else { return }
            capture.share(json: command["data"] as? String, base64: command["base64"] as? String,
                          name: name, from: self)
        default: return
        }
    }

    private func switchCamera(_ enabled: Bool) {
        guard ready, !analysis, !preview.split, !capture.switchLocked, !stoppingFront else {
            event("録画や分割表示、処理を終了してから切り替えてください。", selfie: selfieVisible)
            return
        }
        if !enabled {
            if front != nil { stopFront("外カメラに戻ります。元の場所を映してください。") }
            else { event("外カメラ", selfie: false) }
            return
        }
        guard front == nil else {
            event(selfieVisible ? "内カメラ" : "内カメラを起動中です。", selfie: selfieVisible)
            return
        }
        guard running, let viewport, AVCaptureDevice.authorizationStatus(for: .video) == .authorized,
              view.window?.windowScene?.activationState == .foregroundActive else {
            event("カメラ権限と起動状態を確認してください。", selfie: false)
            return
        }
        ar.session.pause()
        running = false
        normal = false
        lastCameraImage = 0
        preview.selfie.isHidden = false
        let source = FrontCamera(viewport: viewport, deliver: { [weak self] source, viewport, image, pose in
            self?.display(source, viewport, image, pose)
        }, failed: { [weak self] source in
            guard let self, self.front === source else { return }
            self.stopFront("内カメラを使用できないため、外カメラに戻ります。")
        })
        front = source
        source.start()
        DispatchQueue.main.asyncAfter(deadline: .now() + 6) { [weak self, weak source] in
            guard let self, let source, self.front === source, !self.selfieVisible else { return }
            self.stopFront("内カメラの起動がタイムアウトしました。")
        }
    }

    private func display(_ source: FrontCamera, _ area: FrontCamera.Viewport, _ image: CGImage, _ jpeg: String?) {
        guard front === source, ready, !analysis, let viewport else { return }
        guard viewport == area else { source.setViewport(viewport); return }
        let first = !selfieVisible
        preview.selfie.image = UIImage(cgImage: image)
        lastCameraImage = CACurrentMediaTime()
        if first { event("内カメラ（左右反転・AR追跡なし）", selfie: true) }
        if !frameInFlight {
            frameInFlight = true
            send("frame", ["selfie": true, "tracking": "selfie", "info": "内カメラ・左右反転",
                           "depthMode": "内カメラ・深度なし", "boxes": []]) { [weak self] in
                self?.frameInFlight = false
            }
        }
        if poseRequested, !poseInFlight, let jpeg {
            poseInFlight = true
            web.callAsyncJavaScript("return window.MW?.pose?.(jpeg)", arguments: ["jpeg": jpeg],
                                    in: nil, in: .page) { [weak self] _ in self?.poseInFlight = false }
        }
    }

    private func stopFront(_ message: String) {
        guard let source = front else { return }
        front = nil
        poseRequested = false
        lastCameraImage = 0
        // An interrupted selfie must not expose a paused rear frame (or restart
        // the rear camera) while ReplayKit is still starting or stopping.
        waitingForRecording = capture.videoLocked
        preview.selfie.image = nil
        stoppingFront = true
        capture.stopIfActive()
        event(message, selfie: false)
        // Release the camera on its capture queue before ARKit requests it again.
        source.stop { [weak self] in
            self?.stoppingFront = false
            self?.resumeIfNeeded()
        }
    }

    private func place(at point: CGPoint, estimated: Bool) {
        guard normal, running else { event("追跡が正常になるまでゆっくり動かしてください。"); return }
        let target: ARRaycastQuery.Target = estimated ? .estimatedPlane : .existingPlaneGeometry
        guard let query = ar.raycastQuery(from: point, allowing: target, alignment: .horizontal),
              let hit = ar.session.raycast(query).first else {
            event("水平面が見つかりません。近くから床・机・座面を映してください。")
            return
        }
        if let old = anchor { ar.session.remove(anchor: old) }
        // Preserve the working prototype's one-shot raycast and gravity-aligned anchor.
        var transform = matrix_identity_float4x4
        transform.columns.3 = hit.worldTransform.columns.3
        let placed = ARAnchor(name: "MemeWalkerFixedReference", transform: transform)
        anchor = placed
        placement += 1
        ar.session.add(anchor: placed)
        event("配置を固定しました。")
    }

    func session(_ session: ARSession, didUpdate anchors: [ARAnchor]) {
        if let id = anchor?.identifier, let update = anchors.first(where: { $0.identifier == id }) {
            anchor = update
        }
    }

    private func setGoggles(_ enabled: Bool) {
        let landscape = view.window?.windowScene?.interfaceOrientation.isLandscape == true
        preview.split = enabled && running && normal && anchor != nil && !capture.switchLocked &&
            front == nil && landscape && preview.bounds.width > preview.bounds.height
        lastEyeFrame = 0
        event(preview.split ? "着席したまま使用してください。左右は同一映像です。" :
              (enabled ? "追跡が安定してから配置し、着席して横向きにしてください。" : "通常表示"), goggles: preview.split)
    }

    private func tracking(_ state: ARCamera.TrackingState) -> String {
        switch state {
        case .normal: return "normal"
        case .notAvailable: return "追跡不可"
        case .limited(let reason):
            switch reason {
            case .initializing: return "初期化中"
            case .excessiveMotion: return "動きが速すぎます"
            case .insufficientFeatures: return "特徴点不足"
            case .relocalizing: return "再認識中"
            @unknown default: return "追跡制限"
            }
        }
    }

    func session(_ session: ARSession, didUpdate frame: ARFrame) {
        guard ready, running, let orientation = view.window?.windowScene?.interfaceOrientation,
              orientation != .unknown, !ar.bounds.isEmpty else { return }
        lastCameraImage = CACurrentMediaTime()
        if !preview.selfie.isHidden { preview.selfie.isHidden = true }
        let state = tracking(frame.camera.trackingState)
        if normal && state != "normal" { limitedCount += 1 }
        normal = state == "normal"
        frameCount += 1
        let dt = frame.timestamp - lastTime
        if lastTime == 0 || dt >= 0.5 {
            let fps = lastTime == 0 ? 0 : Int((Double(frameCount) / dt).rounded())
            let planes = frame.anchors.filter { $0 is ARPlaneAnchor }.count
            let features = frame.rawFeaturePoints?.points.count ?? 0
            let hot = ProcessInfo.processInfo.thermalState.rawValue >= ProcessInfo.ThermalState.serious.rawValue
            ar.preferredFramesPerSecond = hot ? 30 : 60
            lastInfo = "ARKit \(fps)Hz 平面\(planes) 特徴点\(features) 制限\(limitedCount)" + (hot ? " 高温" : "")
            lastTime = frame.timestamp
            frameCount = 0
        }
        // Never queue stale frames across the WebKit process boundary.
        guard !frameInFlight else { return }
        if preview.split && (!orientation.isLandscape || preview.bounds.width <= preview.bounds.height) {
            setGoggles(false)
        }
        if preview.split {
            // Render only the latest image, at up to 30 Hz, and send its matching pose.
            guard frame.timestamp - lastEyeFrame >= 1.0/30.0 else { return }
            guard preview.drawEyes(frame, orientation: orientation) else {
                setGoggles(false)
                event("ゴーグル映像を取得できませんでした。")
                return
            }
            lastEyeFrame = frame.timestamp
        }
        let camera = frame.camera
        let viewMatrix = camera.viewMatrix(for: orientation)
        let projection = camera.projectionMatrix(for: orientation, viewportSize: preview.split ? preview.eyeSize : ar.bounds.size,
                                                 zNear: CGFloat(CameraMath.near), zFar: CGFloat(CameraMath.far))
        let p = projection.columns
        let transform: Any = anchor.map { Self.columns($0.transform) as Any } ?? NSNull()
        var payload: [String: Any] = [
            "tracking": state, "info": lastInfo, "anchor": transform, "placement": placement,
            "goggles": preview.split,
            "view": Self.columns(viewMatrix), "projection": CameraMath.projection(p.0, p.1, p.2, p.3)
        ]
        geometry.append(to: &payload, frame: frame, viewport: preview.split ? preview.eyeSize : ar.bounds.size,
                        orientation: orientation, origin: anchor?.transform.columns.3, tracked: normal)
        frameInFlight = true
        send("frame", payload) { [weak self] in self?.frameInFlight = false }
    }

    private static func columns(_ matrix: simd_float4x4) -> [Float] {
        CameraMath.columns(matrix.columns.0, matrix.columns.1, matrix.columns.2, matrix.columns.3)
    }

    func sessionWasInterrupted(_ session: ARSession) {
        guard running else { return }
        if preview.split { setGoggles(false) }
        normal = false
        lastCameraImage = 0
        capture.stopIfActive()
        event("ARが中断されました。")
    }

    func sessionInterruptionEnded(_ session: ARSession) {
        guard running else { return }
        event("元の場所を映して再認識してください。戻らない場合は追跡をリセットしてください。")
    }

    func sessionShouldAttemptRelocalization(_ session: ARSession) -> Bool { true }
    func session(_ session: ARSession, didFailWithError error: Error) {
        guard running else { return }
        if preview.split { setGoggles(false) }
        running = false
        normal = false
        lastCameraImage = 0
        capture.stopIfActive()
        if geometry.recover() {
            event("空間認識を水平面のみに切り替えます。")
            resumeIfNeeded()
            return
        }
        event("ARエラー \(error.localizedDescription) カメラの設定を確認し、追跡をリセットしてください。")
    }

    func event(_ message: String, recording: Bool? = nil, goggles: Bool? = nil, selfie: Bool? = nil) {
        var data: [String: Any] = ["message": message]
        if let recording { data["recording"] = recording }
        if let goggles { data["goggles"] = goggles }
        if let selfie { data["selfie"] = selfie }
        send("event", data)
    }

    private func send(_ method: String, _ data: [String: Any], completion: (() -> Void)? = nil) {
        // callAsyncJavaScript passes structured values, so filenames and errors never execute as JS.
        web.callAsyncJavaScript("window.MW?.\(method)(payload)", arguments: ["payload": data],
                                in: nil, in: .page) { _ in completion?() }
    }
}
