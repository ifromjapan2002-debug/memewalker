# 再開メモ　Meme Walker 0.2.0

2026年12月13日。ブランチは `development/astra-native`。アプリの検証対象は [3d702ec](https://github.com/ifromjapan2002-debug/memewalker/commit/3d702ece0876db2505d07960b896304b28c3112b)。[今回の実行](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49104320649) と [テスト記録](TEST_REPORT.md) を参照してください。

## 到達点

- ベースの `e378a74` から分岐しました。トップ階層の Web 版、アイコン、manifest、成功版の `.github/workflows/build-arkit.yml` は変更していません。main へのマージ、ストア提出、課金、広告 SDK の導入はしていません。
- `88bf67c` と `8631224` でネイティブアプリとビルドを追加。初回は iOS 成功、Android はカメラ機能の宣言不足で Lint 失敗。 `113d1bf` で修正し、[両 OS のビルドに成功](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49103487625)しました。
- `04d6d23` で PMD 物理、PMX SDEF/QDEF、座面の高さと接地、人数別の割り当て、負荷診断、ブラウザ回帰テストを追加・修正しました。[4 ジョブに合格](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49103937523)しました。
- `3d702ec` は Swift の録画中断通知をメインスレッドへ移す修正です。Android・描画コードに変更はありません。
- 実機で確認されているのは従来の ARKit Test 0.1 です。今回の 0.2.0 の端末試験は残っています。試験版と異なるバンドル ID は `com.memewalker.astra` です。

## 構成と判断

| 対象 | 再開時に読むファイル | 役割 |
| --- | --- | --- |
| iOS 16 以上 | ios/Sources/App.swift, CameraMath.swift, BundleHandler.swift, Capture.swift | ARSCNView、水平面の一度の raycast、ARAnchor、カメラ行列、ローカル配信、写真合成、ReplayKit |
| Android 10 以上 | android/app/src/main/java/com/memewalker/astra/ | ARCore、OpenGL ES、アンカー、ファイル選択、PixelCopy、MediaRecorder、MediaStore |
| 描画と制御 | runtime/src/app.js, stage.js, memory.js, library.js | 日本語 UI、共通クロック、座面指定、容量の目安、IndexedDB |
| 読込 | archive.js, pmd.js, pmx.js, model.js, assets.js | ZIP、文字コード、材質、VRM/GLB、モーション検査・適用 |
| 運動と変形 | motion.js, demo.js, retarget.js, dynamics.js, skinning.js | 自作動作、足 IK、異形式の転用、付与骨、Ammo、頂点変形 |
| AI | studio.js, studio-video.js, studio-pose.js, studio-vrma.js | 端末で1人の動画を解析、動作の補間、試写・保存・書き出し |
| 配信 | docs/、THIRD_PARTY_NOTICES.md、branding/、tools/release_check.py | 規約と方針の草案、審査手順、ライセンス、アイコン、パッケージ検査 |

カメラ映像と姿勢推定は ARKit / ARCore のネイティブ機能が担当します。映像を JavaScript に毎フレームコピーせず、カメラ・射影・固定アンカーの列優先行列を端末内の透明な WKWebView / Android WebView に渡し、Three.js がモデルを重ねます。行列の独自平滑化は行いません。フレームが滞留しないよう転送中は次の通知を省略します。モデル準備と AI 解析時には AR を休止します。WebAR のエンジンや公開 Web サイトを読み込む経路はありません。

SceneKit に全形式を変換する場合は Android の描画・物理が別実装になります。RealityKit / Metal も iOS の選択肢ですが、MMD・VRM の変形・材質・モーション処理が別途必要です。今回は実績のある ARKit 追跡と、両 OS でテスト可能な描画実装を組み合わせました。Three.js r169 は MMD ローダーを含む版に固定しています。独立した描画面のため、速いカメラ移動で映像とモデルが同期しないおそれがあります。実測で遅延が大きければネイティブの描画面への統合を優先してください。

## 残課題と次の順序

1. **iPhone の実機比較**。試験版と同じ床のマークに 25 cm で配置。端末を左右に 1 m 動かし、追跡中断・縦横切替・再ローカライズ・再配置・撮影を比較。アプリの権限、WKWebView 内のファイル選択、JS/WASM、保存の永続性を確認します。
2. **許可された実物のモデル**。外部 PMX ZIP と VMD、VRM 0.x / 1.0 と VRMA を各1組。日本語・中国語の相対パス、欠損画像数、透明度、表情、ねじり、袖の追従、髪・スカートの貫通を動画で確認します。PMX ソフトボディ、追加 UV、全ての材質・物理モーフ、MMD と完全に同じ変形順序は未対応です。剛体やウェイトのないモデルを自動修復する機能はありません。
3. **負荷と振付**。同一モデル複製と異種混在で 1・2・3・5・8 人を試します。1本を全員、個別に複数本、原位置と中央補正を比較。重いモデルの複製は GPU・メモリに依存します。負荷制限は頂点と画像を基にした概算で、OS の空きメモリの保証はありません。クリップ変更時はモデルを再展開しません。
4. **AI と着席**。単眼・1人・15 Hz の推定です。手指、奥行き移動、遮蔽・後ろ向き・足滑りは誤差が残ります。VRMA は15骨と腰移動、再編集用 JSON を保存できます。VMD への書き出しは未対応。家具は位置と向きの指定が必要で、椅子の自動分類、深度メッシュ遮蔽、障害物回避には未対応です。
5. **Android 実機と配信**。ARCore 対応端末で同じ項目を反復し、録画のフレーム落ち、発熱、ファイル保存先、WebView の互換性を記録。ゴーグルは単眼複製で、両眼立体視には未対応です。FBX、BVH、VPD は未対応。広告・課金は [配信準備](docs/Release.md) の検討までです。運営者情報、権利確認、申請用署名、ストアの料金・条件の確認と承認が必要です。

再現手順は [README](README.md) と [TEST_REPORT](TEST_REPORT.md) にあります。添付引き継ぎ資料、試験 IPA、外部テスト動画、鍵、証明書はリポジトリに含めていません。

## ゴーグル表示修正（2026-12-13）

旧版は全画面映像を横半分に圧縮し、iOS は ARSCNView を CAReplicatorLayer で複製していました。iOS は ARFrame の実カメラ画像を各眼の viewport に合わせて変換し同一画像を二つのレイヤーに表示、Android は各眼の ARCore display geometry を使用します。描画側は対応する投影行列を受け取るまでモデルを非表示にし、通常画面への復帰と拒否時の UI を回帰テストします。単眼複製のままで、レンズ歪み補正・両眼立体視は未対応です。実機でのカメラの向き、左右の表示、追跡、性能を確認する必要があります。

## 複数キャラクター・振付の個別割当（2026-12-14）

人数追加時はモデルのみ複製し、振付は未設定。素材欄に個別のモデル・振付選択と解除を追加。一括操作は折りたたみへ移し、複数振付入りZIPは各役に明示割当します。異なるVMDの実サンプル、個別選択、ZIPの逆順指定、保存復元、失敗時の保持の回帰テストを追加。既存の素材本来の位置・共有再生時間は維持します。実機確認は別途必要です。

## 自律交流と入力（2026-12-14）
人型向け6待機スタイル・歩行調整・視線、1人でのAR接近・横並び追従・キス/頭をなでる近似仕草を追加。追従はゴーグル中は禁止、位置追跡喪失時は停止します。iOS GameController / Android ネイティブ入力から共通制御に接続。障害物回避、顔・頭部接触IK、専用表情モーフ、Joy-Con単体対応の保証は未実装。実機検証が必要です。
