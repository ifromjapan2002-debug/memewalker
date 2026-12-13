import UIKit
import ARKit
import SceneKit
import simd
import WebKit
import AVFoundation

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

// Scale the full camera layer, then duplicate it exactly. There is only one AR session.
// The clear WebGL overlay reproduces this layout separately in goggles mode.
final class CameraContainer: UIView {
    override class var layerClass: AnyClass { CAReplicatorLayer.self }
    let camera = ARSCNView(frame: .zero)
    var split = false { didSet { setNeedsLayout() } }

    override init(frame: CGRect) {
        super.init(frame: frame)
        clipsToBounds = true
        addSubview(camera)
    }
    required init?(coder: NSCoder) { fatalError("Storyboard not used") }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard let replicator = layer as? CAReplicatorLayer else { return }
        camera.bounds = bounds
        camera.center = CGPoint(x: split ? bounds.width / 4 : bounds.midX, y: bounds.midY)
        camera.transform = CGAffineTransform(scaleX: split ? 0.5 : 1, y: 1)
        replicator.instanceCount = split ? 2 : 1
        replicator.instanceTransform = CATransform3DMakeTranslation(bounds.width / 2, 0, 0)
    }
}

final class WalkerController: UIViewController, ARSessionDelegate {
    private let preview = CameraContainer(frame: .zero)
    private var ar: ARSCNView { preview.camera }
    private var web: WKWebView!
    private let capture = Capture()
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
            self?.event(message, recording: recording)
        }
        loadRenderer()
    }

    func loadRenderer() {
        ready = false
        analysis = false
        preview.split = false
        web.load(URLRequest(url: BundleHandler.startPage))
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        resumeIfNeeded()
    }

    func suspend() {
        UIApplication.shared.isIdleTimerDisabled = false
        ar.session.pause()
        running = false
        normal = false
        capture.stopIfActive()
    }

    func resumeIfNeeded() {
        guard ready, !analysis, !running, !requestingAccess,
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
        let options: ARSession.RunOptions = pendingReset ? [.resetTracking, .removeExistingAnchors] : []
        lastTime = 0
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
        case "reset":
            anchor = nil
            pendingReset = true
            limitedCount = 0
            running = false
            resumeIfNeeded()
            event("追跡をリセットしました。床や机を映してください。")
        case "place":
            let x = (command["x"] as? NSNumber)?.doubleValue ?? 0.5
            let y = (command["y"] as? NSNumber)?.doubleValue ?? 0.5
            guard (0...1).contains(x), (0...1).contains(y) else { return }
            place(at: CGPoint(x: ar.bounds.width * CGFloat(x), y: ar.bounds.height * CGFloat(y)),
                  estimated: command["estimated"] as? Bool == true)
        case "goggles":
            preview.split = command["enabled"] as? Bool == true
            event(preview.split ? "着席したまま使用してください。左右は同一映像です。" : "通常表示", goggles: preview.split)
        case "photo":
            guard running, let png = command["overlay"] as? String else {
                event("AR画面を表示してから撮影してください。")
                return
            }
            capture.photo(camera: ar.snapshot(), overlay: png, split: preview.split)
        case "video":
            capture.video(enabled: command["enabled"] as? Bool == true)
        case "export":
            guard let name = command["name"] as? String else { return }
            capture.share(json: command["data"] as? String, base64: command["base64"] as? String,
                          name: name, from: self)
        default: return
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
        let camera = frame.camera
        let viewMatrix = camera.viewMatrix(for: orientation)
        let projection = camera.projectionMatrix(for: orientation, viewportSize: ar.bounds.size,
                                                 zNear: CGFloat(CameraMath.near), zFar: CGFloat(CameraMath.far))
        let p = projection.columns
        let transform: Any = anchor.map { Self.columns($0.transform) as Any } ?? NSNull()
        let payload: [String: Any] = [
            "tracking": state, "info": lastInfo, "anchor": transform, "placement": placement,
            "view": Self.columns(viewMatrix), "projection": CameraMath.projection(p.0, p.1, p.2, p.3)
        ]
        frameInFlight = true
        send("frame", payload) { [weak self] in self?.frameInFlight = false }
    }

    private static func columns(_ matrix: simd_float4x4) -> [Float] {
        CameraMath.columns(matrix.columns.0, matrix.columns.1, matrix.columns.2, matrix.columns.3)
    }

    func sessionWasInterrupted(_ session: ARSession) {
        normal = false
        event("ARが中断されました。")
    }

    func sessionInterruptionEnded(_ session: ARSession) {
        event("元の場所を映して再認識してください。戻らない場合は追跡をリセットしてください。")
    }

    func sessionShouldAttemptRelocalization(_ session: ARSession) -> Bool { true }
    func session(_ session: ARSession, didFailWithError error: Error) {
        running = false
        normal = false
        event("ARエラー \(error.localizedDescription) カメラの設定を確認し、追跡をリセットしてください。")
    }

    func event(_ message: String, recording: Bool? = nil, goggles: Bool? = nil) {
        var data: [String: Any] = ["message": message]
        if let recording { data["recording"] = recording }
        if let goggles { data["goggles"] = goggles }
        send("event", data)
    }

    private func send(_ method: String, _ data: [String: Any], completion: (() -> Void)? = nil) {
        // callAsyncJavaScript passes structured values, so filenames and errors never execute as JS.
        web.callAsyncJavaScript("window.MW?.\(method)(payload)", arguments: ["payload": data],
                                in: nil, in: .page) { _ in completion?() }
    }
}
