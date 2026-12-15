# 0.3.0（ビルド2）試験記録

2026年12月15日。[開発ブランチの実行 49436037208](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49436037208) とクラウド上の Linux で確認。対象のアプリコードは `e7f8f4f5b9e04fba6a55b9887b199a2002975209`。実機へのインストール・カメラ・センサー・撮影保存は未確認です。

## 成果物と照合

GitHub へのログインが必要です。Actions の保持期限は両方とも2026年12月22日 01時13分ごろ（UTC）となっています。期日後は同一コミットの再実行で再生成できます。再生成時の署名とファイルハッシュは変わることがあります。

| 配布物 | ZIPの中身 | 展開後のバイト数 | 展開後の SHA-256 |
| --- | --- | ---: | --- |
| [iPhone 用 ZIP](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49436037208/artifacts/16831696211) | 未署名 `MemeWalker.ipa` | 16,106,221 | `c430dad7c213d4152439506811878194e653a8ecabf0274450932edb79fe5889` |
| [Android 用 ZIP](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49436037208/artifacts/16832000747) | デバッグ署名 `app-debug.apk` | 18,292,598 | `f114c21dbebdcfd2f83cbe6db4f7e63679fd65fb629e796e323b82977b389d6c` |

取得した外側の ZIP を GitHub のダイジェストと照合し、両方の内部ファイルの CRC を確認。IPA の `Payload/MemeWalker.app/dist/` と APK の `assets/` の9ファイルをローカルの `dist/` とバイト単位で比較し、すべて一致しました。ローカルで別途作る APK は CI とデバッグ鍵が異なり得ます。

## 検証内容

| 検査 | 結果 |
| --- | --- |
| 監査前 | `5fe5029` で既存の Node 34件、ブラウザ操作と物理検証を実行。追跡・入力、再生不能な選択での追従解除などを修正 |
| [共有コード](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49436037208/job/152173130544) | CI・ローカルとも Node 86件合格。失敗・スキップ0。体格、歩行接地、視線、着席、手のIK、個別設定、探索、停止、期限切れ、簡略障害物、末端補正を含む |
| [ブラウザ](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49436037208/job/152173237526) | 5本合格。1〜8人、個別振付と不正入力の復旧、PMD・PMXのAmmo 80ステップ、SDEF/QDEF、VRM・VRMA、両画面の遮蔽、縦横編集、VRM再読込、着席・乾杯・飲食、受け渡し、役別設定の復元、内カメラの排他制御を確認 |
| [iOS](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49436037208/job/152173237681) | macOS の Swift 試験、深度の単位・信頼度・4方向・行幅・床境界、Xcode 実機向け Release ビルド、IPA 展開・同梱検査に合格。AppIntents 非依存によるメタデータ抽出省略の警告あり |
| [Android](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49436037208/job/152173237512) | Java で深度の向き・クロップ・行幅・符号・床を検証。Gradle の assembleDebug と lintDebug に合格。取得した APK で v2署名、16 KB整列、minSdk 29、targetSdk 36、権限 CAMERA のみを確認。Gradle 9 移行前に非推奨機能の確認が必要 |
| ローカルの動画試験 | 外部の全身動画1本で195/195コマ検出、解析約22秒。動作適用、保存、再読込、削除、書出しと再読込が成功。鏡像JPEGの別試験で同意前・停止後の破棄、推論と骨格反映、期限切れ、再開、壊れた入力を確認。検出率は関節精度を示しません。試験動画は同梱しません |
| 配布前静的検査 | `tools/release_check.py` でアイコン、権限、ライセンスの目印、Ammo・MediaPipe のハッシュ、各パッケージを確認。ストア審査や外部素材の権利を保証する検査ではありません |

初回の iOS ジョブは macOS ランナーを確保できず終了。標準 Intel ランナーに変更し、XcodeGen は公式 2.49.1 の ZIP を SHA-256 で固定しました。中間版 [638730a の実行](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49435034631) と最終版で両OSとも成功しました。比較用のトップ階層 Web 版と旧 ARKit 試験用ワークフローには変更がありません。

## 再現方法

[README](README.md) のビルドに続き `runtime/` で実行します。ブラウザには Chrome または Chromium が必要です。ローカル動画を使う最後の2件は CI 対象外です。

```sh
npm test
npm run smoke
node tests/assets-browser.mjs
node tests/occlusion-browser.mjs
node tests/creator-browser.mjs
node tests/social-browser.mjs
node tests/studio-browser.mjs /path/to/permitted-full-body.mp4
node tests/live-browser.mjs /path/to/permitted-full-body.mp4
```

実機試験手順と未検証項目は [NATIVE_TRIAL.md](NATIVE_TRIAL.md)、段階別の変更は [STATUS.md](STATUS.md) に記載しています。

---

# 過去の記録　0.2.0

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
