# Android の回帰確認

## ホスト上で実行

リポジトリ直下で JDK 17 を使う。最初のテストには端末と Android SDK は不要。

```sh
javac -d build/host android/app/src/main/java/com/memewalker/astra/SpatialSamples.java android/tests/SpatialSamplesTest.java
java -cp build/host com.memewalker.astra.SpatialSamplesTest
```

4 方向の回転、クロップ、行・画素の余白、深度 0 と符号なし 16 ビット値、不正な長さ、床ポリゴン内の矩形を合成データで検査する。

共有ランタイムをビルドし、Android SDK 36 と Build Tools 35.0.0 を導入した環境で以下を実行する。

```sh
gradle -p android :app:assembleDebug :app:lintDebug
python3 android/verify_apk.py
python3 tools/release_check.py android/app/build/outputs/apk/debug/app-debug.apk
```

## Android 実機で確認する項目

- 外カメラで床を検出し配置する。深度を切り替え、固定位置が動かないことを確認する。深度非対応機では平面検出と手動指定を確認する。
- 深度対応機で少し視点を動かし、手前の机で足だけが隠れるかを確認する。縦、左右の横向き、着席して左右表示の順に、実際の境界と遮蔽位置、写真と無音動画を比較する。
- 配置した床の範囲から外れた場所や追跡を失った状態で、自律移動が停止するかを確認する。ARCore の水平面には家具種別がない。座面は手動で指定する。
- 録画中、左右表示中、撮影処理中に切り替えが拒否されることを確認する。ARCore 内カメラ非対応機では、外カメラの追跡が保たれるかを確認する。
- 内カメラで鏡像とキャラクターを同時に写真と動画に保存する。深度、実空間への配置、左右表示は使えないことを確認する。姿勢推定をオンにし、片手を上げて向きと遅延を確認し、オフに戻す。
- バックグラウンド復帰、カメラ中断、端末回転後のカメラ方向・録画状態を確認する。内カメラ使用中に障害が起きた場合は録画を停止し、自動的には外カメラへ移らない。手動で外カメラへ戻した後は再配置する。
- 保存先の選択で avatar.vrm と motion.vrma が区別されることを確認する。

深度は表示中の各フレームで取得できた場合に限り、片眼分の表示領域を 96 × 72 に標本化する。平面から推定する箱は約 3 Hz、最大 32 件。障害物検出の完全性は保証できない。内カメラの姿勢入力は長辺最大 480 画素の JPEG、送信間隔 140 ms 以上。どちらも明示的な有効化が必要。
