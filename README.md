# Meme Walker 0.2.0 開発版

iPhone は ARKit、Android は ARCore でカメラと空間を追跡します。モデル、モーション、動画解析の処理は端末内で行います。スマートフォンでの実機検証前です。最初に [進捗と既知の制約](STATUS.md) と [試験結果](TEST_REPORT.md) を確認してください。

## Windows と iPhone で試す

1. GitHub にログインし、[開発ブランチのビルド一覧](https://github.com/ifromjapan2002-debug/memewalker/actions?query=branch%3Adevelopment%2Fastra-native) を開きます。緑のチェックがある最新の **Meme Walker Native** の実行を開きます。旧試験版の実行と区別してください。
2. 下部の **Artifacts** から **MemeWalker-iOS** を選びます。ダウンロードした ZIP を展開して `MemeWalker.ipa` を取り出します。`offline-runtime` はビルド用の中間データです。
3. 以前の試験版と同じ方法で IPA を iPhone の「ファイル」に保存します。Windows の AltServer を起動し、iPhone と PC を接続します。AltStore Classic の **My Apps → ＋** で `MemeWalker.ipa` を選んで署名・インストールします。無料署名には更新期限とアプリ数の制限があります。
4. **Meme Walker** を開き、カメラを許可します。試験版 **MW ARKit Test** とはアプリ ID が異なります。試験版を比較用に残せますが、空き枠を確認してください。

## Android で試す

Android 10 以上で Google Play 開発者サービス（AR）に対応する端末が対象です。同じ実行の **MemeWalker-Android** を展開し、`app-debug.apk` をテスト端末で開きます。自分のビルドを確認してインストールしてください。必要なら Google Play 開発者サービス（AR）と Android System WebView を更新します。

デバッグ署名はビルド環境ごとに変わることがあります。異なる署名の APK は上書きできません。アプリを削除すると端末内の保存セットや生成履歴も消えるので、先に元のモデル・モーションを保管し、必要な AI 動作を JSON で書き出してください。

成果物は通常7日間で期限切れになります。期限後はリポジトリの管理者が成功した実行の **Re-run all jobs** で再生成できます。試験版専用の **Build Meme Walker ARKit Test** では 0.2.0 は生成されません。

## 操作

Linux の Chromium で生成した試写画面です。スマートフォンでの実写合成は未確認です。

<img src="screenshots/wave.png" alt="標準ロボットが手を振る試写画面" width="235"> <img src="screenshots/size.png" alt="身長や座面の高さを調整する操作パネル" width="235">

![横画面での3人ダンス試写](screenshots/trio.png)

- **配置**　床や机をゆっくり映し「正常」で画面をタップします。中央の「配置」でも置けます。「設定 → 追跡をリセット」でアンカーを消します。まずは標準ロボットで確認してください。
- **素材**　「モデルを選ぶ」で PMX、PMD、ZIP、VRM、GLB を選びます。MMD は参照画像とフォルダ構成を保った ZIP を推奨します。ZIP 内は最初の対応モデルを使用します。VRM・GLB は画像を内蔵したファイルが対象です。外部リンクは読み込みません。
- **ダンス**　「VMD / VRMA を選ぶ」で動作を読み込みます。「試写」でカメラを止めて確認し、「ARに戻る」で再開します。動作の切り替え、「読込モーション」の再生、速度、再生位置、ループは「動作」にあります。
- **1〜8人**　モデルを選んでから人数を増やすと、1人目を複製します。「割当 → 全員」で1本または人数分のモーションを選びます。ファイル選択画面の並びに注意し、役が入れ替わったら「割当」で個別に選び直してください。別々のモデルも個人に指定できます。モデルの入れ替えでその人の振付は外れます。
- **調整**　身長 5 cm〜10 m、向き、隊形、間隔を調整できます。横一列・二列では大きな水平移動を補正します。「素材本来の位置」は踊り手ごとの位置を含む振付に使います。同じファイルで全員を踊らせる際にこれを選ぶと重なります。
- **移動**　左下のスティックを倒します。「歩く」を押して走行に切り替えます。外部モーションは移動中に解除されます。「動作」で再度選択できます。
- **着席**　まず椅子の近くの床に配置し、「調整 → 座面を指定」を押して座面をタップします。床から座面までの高低差が 5〜120 cm なら推定値を使います。座面が検出できないときは椅子の直下に相当する床へ置き、「床から座面まで」を手動で設定して「座る」を押します。「立つ」で立ち上がります。仮想の椅子は出ません。手前の家具による遮蔽には未対応です。
- **動画から生成**　「動作 → 動画から動作を生成・管理 → 動画を選ぶ」。利用許可のある、固定カメラで全身を撮った1人の動画を選びます。0.5〜60 秒、300 MB 以下、H.264 の MP4 を推奨します。MOV などは端末のデコーダーに依存します。解析後、骨格プレビューで動きを確認し「動作を適用」を押します。端末に保存、JSON の書き出し・再読込、VRMA 書き出しに対応します。
- **保存**　「素材」の「保存」でモデルと外部モーションを1セット保存し、「復元」で読み込みます。上書き保存で、配置や身長は含みません。AI 動作は動画解析画面で別に保存します。端末内保存には WebView の IndexedDB が必要です。
- **撮影**　AR画面の「写真」または「録画 → 録画を開始」を選びます。「● REC 停止」で終了します。録画は画面に表示された操作部や録画表示も含み、マイク音声は収録しません。iPhone は「写真」、Android は Pictures / Movies の MemeWalker フォルダを確認します。
- **UI とゴーグル**　「UIオフ」の後はタップで戻ります。横向きで「設定 → ゴーグル表示 → 左右分割を開始」。左右は同じ映像です。背面カメラを覆わず、必ず座って使用し、歩かずに画面タップで終了します。
- **負荷対策**　「設定」で追跡、描画 fps、骨・剛体数、画像不足、物理の実行状況などを確認します。動作が重い場合は人数を減らし、「低負荷描画」をオン、必要に応じて「髪・衣服の物理」をオフにします。端末が熱くなったら使用を中止してください。

## 開発・ビルド

Web 版の HTML と [実機確認済みの試験ワークフロー](.github/workflows/build-arkit.yml) はそのままです。[開発版のワークフロー](.github/workflows/native.yml) は XcodeGen・macOS・未署名 IPA 化の手順を引き継ぎ、別ターゲットをビルドします。対象ブランチは `development/astra-native`。Windows で手元に保存する場合は空きのある D ドライブなどを使用します。

```powershell
Set-Location D:\
git clone --branch development/astra-native https://github.com/ifromjapan2002-debug/memewalker.git
Set-Location memewalker\runtime
npm ci
npm test
npm run build
Set-Location ..
```

Node.js 22 以上と curl が必要です。出力はルートの `dist/` です。Android は JDK 17、Android SDK 36、Gradle 8.13 で `gradle -p android :app:assembleDebug :app:lintDebug` を実行します。iOS は GitHub Actions に任せられます。実行時に有料 API や専用サーバーは不要です。

[配信準備・収益化](docs/Release.md) ・ [プライバシー方針案](docs/Privacy.md) ・ [利用条件案](docs/Terms.md) ・ [ライセンス](THIRD_PARTY_NOTICES.md)
