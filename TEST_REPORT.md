# 0.2.0 試験記録

2026年12月13日。対象コミット `3d702ece0876db2505d07960b896304b28c3112b`。 [GitHub Actions 実行 49104320649](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49104320649) のログと、クラウド上の Linux で再現しました。実機向けパッケージの生成と、端末上での動作確認を分けて記録しています。

## 成果物と照合

GitHub Actions の runtime、browser、ios、android がすべて成功しました。Xcode 16.4 で録画中断時のメインスレッド処理に関する Swift 警告の解消を確認しました。App Intents を使用していないため、同メタデータ抽出はスキップされています。

2026年12月20日 UTC までの GitHub 成果物です。ハッシュはダウンロードした ZIP 全体の SHA-256 を示します。別の実行では変わります。

| 成果物 | ZIP の SHA-256 |
| --- | --- |
| [MemeWalker-iOS](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49104320649/artifacts/16671942879) | `4853b07e1641799d944547ca9da3af2b067c164fb5b5604f1a0e6222e0c6b20b` |
| [MemeWalker-Android](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49104320649/artifacts/16672625094) | `c38b93d75a929ab614c8624ec0364b0212fb7171b6c50c5a6b808337f1973fe0` |

## ビルドと動作の区別

| 項目 | 実装とクラウドで確認した内容 | 実機でのみ確定できること |
| --- | --- | --- |
| ARKit | Swift の行列・パス試験、XcodeGen、iPhone 用 Release のビルド・未署名 IPA の内容検査 | AltStore 署名、起動、権限、追跡の安定度、WebKit の遅延、再ローカライズ |
| ARCore | API 36 で debug APK 生成、Lint、ARCore 同梱と ARM64 の整列 | Google Play 開発者サービス、カメラとモデルの合成・追従、再配置 |
| PMX / PMD / ZIP | 自作バイナリで読込、画像パス、描画、剛体、ジョイント、VMD、破損・循環・危険なパスの拒否を試験 | 実際の大規模モデル、材質、抜けた画像、複雑な付与順序やウェイト |
| VRM / GLB / VRMA | 合成 VRM 0.x と 1.0、GLB コンテナ、VRMA 再生、VMD からの骨格転用、VRMA からの人型転用 | 実際のモデルの表情、MToon、Spring Bone、座標系の相違 |
| 歩行・走行・動作 | 身長 25 cm・1.65 m・4 m で標準モデルの直進を各3周期、足の接地、着席、しゃがみ、立ち上がり、ジャンプ、手振り等を数値検査 | 旋回と歩行の自然さ、端末の処理落ち、異なる骨格比率での見え方 |
| 衣服と物理 | BDEF、SDEF、QDEF のねじり変形、Ammo の剛体とジョイントを WebGL で試験 | 袖・服・髪・スカートの実際の形、貫通、発散、モデル固有の設定 |
| 複数人 | 1〜8人の配置を数値検査。UI では標準モデルを 1→2→3→5→8→1 と変更。2人に別の VMD を割当、シーク、失敗時の復旧を確認 | 外部の5人用振付、8体の実負荷、熱、同期、左右順 |
| AI 動作 | 実動画で端末向け推論コードを実行。姿勢プレビュー、標準モデルに適用、保存、再読込、削除、JSON 再取込、VRMA 書出し | iPhone / Android の動画形式・推論速度、外部人物モデルに適用した精度 |
| 家具とゴーグル | 合成アンカーで 46 cm の座面差を検出。足の届かない座面の姿勢も数値試験。左右分割の開始・終了コマンドを確認 | 実物の椅子・ソファ・床、追跡のずれ、実ゴーグルの画角と快適性 |
| UI・写真・動画 | 操作表示、保存セット、録画同意・開始・停止の JS と模擬 Android 間の通信を確認。ネイティブ撮影コードを両 OS でビルド | カメラ画像とモデルの合成写真、録画ファイルの再生、保存先、権限拒否、音声なしの確認 |
| 配信準備 | 独自アイコン、同梱ライセンス、姿勢モデルと WASM の SHA-256、権限を静的検査 | 審査可否、登録、広告・課金・ストア公開は対象外 |

**今回の iPhone・Android 実機テストとシミュレーターテストはいずれも未実施です。** 実機動作の報告があるのは旧 ARKit Test と旧 Web の一部機能です。

## 実行結果

- Node.js テストは 33 件合格、失敗・スキップ 0 件。GitHub の Node.js 22 と Linux クラウドの Node.js 24 で確認しました。
- Chromium で配布用レンダラーを操作し、正常なモデルと振付を保持したまま壊れた PMX、カメラ専用 VMD を拒否しました。初回に「割当」が未選択となっていた不具合を修正し、2人に別々のモーションを読み込む回帰テストを追加しました。
- WebGL 2 とローカル Ammo を使用。自作の PMX 3 組と PMD 1 組で各80ステップの物理演算を確認しました。160度ねじる合成三角形の描画面積は BDEF 17、SDEF 556、QDEF 556 ピクセルでした。単一の極端な試験条件で、衣服全体の再現度を示す値ではありません。
- Android のローカル検査は Lint 指摘 0、デバッグ署名 v2、16 KiB 整列、アセット9個のバイト照合、カメラ権限、ARCore ライブラリ確認に合格。Gradle 9 への更新前には非推奨 API の見直しが必要です。CI の APK とローカル APK は別のデバッグ鍵を使います。
- 旧 ARKit ビルドの SHA-256 は `eefc0ca583bf49d2fc71e1116de8038f47a25540e0761f64837c977370a89f27` で添付原本と同一です。旧 Web と試験ワークフローは `e378a74` から変更なしです。

## 動画からの推論

[TensorFlow.js Models のテスト動画](https://github.com/tensorflow/tfjs-models/blob/c731b9ebbd6f4c9e8bf99b0df76bbdbf9c25b07f/pose-detection/test_data/pose_squats.mp4) をクラウド内で使用しました。動画はアプリとリポジトリに同梱していません。入力 SHA-256 は `ea9151e447b301985d5d65666551ef863b369a2e0f3a71ddd58abef2e722f96a` です。

13秒のスクワット動画を 15 Hz でサンプルし、195 サンプル全てで必要な関節を検出しました。Linux Chromium での解析時間は、操作試験で 25.1 秒、骨格への再適用試験で 22.7 秒でした。低いフレームレートの原動画には同じ画像の再利用が含まれます。これは処理経路の確認で、正解データに対する関節角度の精度やスマートフォンの速度は測っていません。テスト中はローカル試験用の配信元以外への HTTP 通信を拒否しました。

同じ動画から得た JSON と VRMA を合成 VRM 0.x・1.0 に再適用しました。左ひざの回転を表すクォータニオンの X 成分の最小・最大を比較し、書出し前後の差は両モデルとも 0.000001 未満でした。日本語の MMD ボーン名を持つ自作骨格でも VRMA の左ひざの値が約 0.076〜0.803 と変化しました。これは単一関節の転送確認です。外部衣装や全身の見た目は未評価です。

## 再実行

```sh
cd runtime
npm ci
npm test
npm run build
# Chromium が /usr/bin/chromium 以外なら CHROME_PATH と CHROMIUM_PATH を指定
npm run smoke
node tests/assets-browser.mjs
node tests/studio-browser.mjs /path/to/authorized-full-body.mp4
cd ..
# 同じ動作から書き出した JSON と VRMA がある場合
node tools/verify_pose.mjs motion.mwpose.json motion.vrma
python3 tools/release_check.py --dist
gradle -p android :app:assembleDebug :app:lintDebug
python3 android/verify_apk.py
python3 tools/release_check.py android/app/build/outputs/apk/debug/app-debug.apk
```

`android/verify_apk.py` は ANDROID_HOME と Build Tools 35.0.0 を使用します。iOS は [native.yml](.github/workflows/native.yml) の macOS ジョブを使用します。個人のモデル、動画や秘密鍵を GitHub にアップロードする必要はありません。

## 最初の実機確認

1. 試験版と同じ机に標準モデルを置き、端末を左右に動かします。アプリ切り替え後の復帰と再配置も確認します。
2. 権利のある MMD ZIP と VMD を1人分選び、次に VRM と VRMA を試します。試写と AR の両方で確認し、画像不足、骨数、剛体数、fps を記録します。
3. 写真を1枚、録画を5秒保存し、アプリ外で再生します。その後に複数人、短い自作動画の AI 解析、着席、座った状態でのゴーグル表示へ進みます。
4. 問題が出たら機種、OS、素材形式、人数、身長、動作、発生手順、設定の診断値を控えます。私的素材や個人情報を公開 Issue に添付しないでください。
