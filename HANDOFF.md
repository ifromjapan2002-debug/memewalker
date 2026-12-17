# Meme Walker — 開発引継ぎ

更新: 2026-12-17 (JST) / branch: `development/astra-native`

## 基準・作業ルール
- このブランチの最新HEAD、CI、関連コードを正とする。過去のチャットは参照不要。まずこの文書を読み、必要なファイルだけ取得する。
- 既存機能・保存ID・既存モデル/モーション対応を維持する。Work・有料素材・有料APIは使用しない。素材は権利を確認し、端末内処理を維持する。
- 新規修正は最小差分と回帰テストを同じコミットに入れ、push CIの結果を確認する。未完了のCIを成功扱いしない。

## 確認した状態
- 基準コミット: [87c3cc8](https://github.com/ifromjapan2002-debug/memewalker/commit/87c3cc8cb20d47b9f732bb2f9fcb9c13359d21c8) — CC0髪・衣装の独立移植と骨格再マッピング。
- [Native CI](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49551694431): runtime（npm ci/test/build）、browser（パッケージUI・素材・遮蔽・creator・交流）、iOS IPA、Android APK/lint/release check がすべて成功。
- [Creator visual checks](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49551694371): Chromium描画・エクスポート検証が成功。画像の人間による目視品質評価はこの引継ぎ作業では未実施。
- CC0素材由来の女性 Shibu、男性 Fumiriya、交換用 Shino。Shibuのみ独立した髪/衣装交換が可能。従来の生成モデルは引き続きVRM 1.0、CC0編集モデルはVRM 0.x。根拠と制約は [CreatorAnatomy.md](docs/CreatorAnatomy.md) を参照。

## 今回の変更
- `runtime/src/creator-authored.js`: GLBヘッダ・チャンク境界・4バイト整列を読み取り前に検証し、不正JSONを明示的に拒否。パーツ専用Shinoを基準モデルとして直接編集する誤用を防止。
- `runtime/tests/creator-authored.test.js`: 短い/不正なGLB、巨大JSON長、無効JSON・null、ドナー誤用と正常データの回帰テスト。
- `.github/workflows/creator-preview.yml`: creator関連テスト・素材・CSS・依存関係の変更でも描画検証が起動するよう修正。
- この変更のCI結果はコミット直後には未確定。最新HEADのpush runsを次の作業開始時に確認すること。

## 2026-12-16 続きの作業
- 4bace68 の runtime npm test/build は成功。Native [49596163692](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49596163692) の残りと [描画49596163597](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49596163597) は確認時に実行中。
- 87c3cc8の描画ログに埋め込まれた画像を目視: authored-front、swap-hair-front、swap-outfit-front は実質同じ髪・衣装。swap-both-seated も元の制服でスカートが大きく開く。male-front は男性モデルを表示。交換後の衣装フィットの評価は旧プレビューでは無効。
- 原因: creator-preview.js の geometryKey が女性の authoredHair/authoredOutfit と髪長を除外し、男性の width/height を除外していた。creator-state.js に判定を分離し、実メッシュの焼き込み設定を含める。男性の顔にも生成モデル専用のlive morph処理を適用しない。従来モデルのlive morph挙動は維持。
- 新規 creator-preview-key.test.js で再ロード判定を回帰テスト、描画CIで交換操作が同期的に再ロードを要求し、完了まで待つことを検証。新しいCIはコミット後に確認する。
- 次回は修正済みの描画結果で初めて独立交換の見た目を評価し、衣装の肌欠け・貫通と髪の境界を修正する。旧画像だけでフィットの良否を断定しない。

## 2026-12-16 描画評価とスカート衝突調整
- 7b64cc0: [Creator visual checks](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49596769943) 成功。Native [49596770098](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49596770098) runtime/browser/android 成功、iOSは確認時未完了。
- 描画ログの14画像を目視確認: ロングヘア、衣装（青リボン）、同時交換、男性の全身/顔/ダンスが実際に表示された。着席のスカートが大きく外側に開く。ロング髪の前方/側方の細い毛束が突出する。立位の明確な大きい肌欠損はこの解像度では確認できないが、貫通なしとは断定しない。
- pinned Shibu/ShinoのVRMメタデータ・Shibuのbody skin頂点をGitHubから直接確認。6本のスカートspringは20mmのhitRadius、太腿の3球は各81mm。肌頂点の実測最大半径は上から約87/81/72mm。スカート専用コライダーを複製・適合しhitRadiusを6mmに変更、他のspringや原素材、男/外部/従来モデルは不変更。着席時の過剰な押し出しの軽減を狙う試験的変更。詳細はCreatorAnatomy.md。衝突の完全解決は未確認。
- 回帰テストで女性の旧/交換衣装、他spring・maleの保持を検証。着席画像を前/側/背から追加。新CIが完了したら旧画像と比較し、肌貫通とスカートの広がりを確認する。髪の突出は次回の優先課題として残す。

## 2026-12-16 CC0モデルの表示倍率と衝突半径
- 基準 8474c22 の [Native](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49600359915) は failure。runtime/browser/android 成功、ios は cancelled、stepsなし・ログ404で原因不明。[描画](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49600359831) 成功。7b64cc0と交換後の着席正面を比較し、裾の左右の広がりはやや縮小。横からは太腿前部が覆われず、前髪は立位でも水平に突出。旧画像には同じ側面・背面がなく比較不可。
- assets.js で身長を1に正規化する一方、three-vrm v3.4.2 の VRMSpringBoneColliderShapeSphere と VRMSpringBoneJoint は半径を世界座標の距離として直接使用。creator-spring-scale.js で編集済みCC0 VRM 0の球とジョイントだけ、初期化・リサイズ等のreset時に元半径×ワールド倍率を適用。ファイル出力値は維持。描画CIに交換後の顔の前・側面を追加。
- Nodeの新規テスト2件と変更JSの構文確認に成功。push CIの結果は下記参照。

- [2ebec02](https://github.com/ifromjapan2002-debug/memewalker/commit/2ebec02c724cbaf4733e01010d16df4856f4cc25) の [Native](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49685953961) は runtime 125/125・build、browser、Android APK/検査成功。[ios](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49685953961/job/153047653763) は記録時queued。Native全体の成功は未確認。直前の8474c22と7b64cc0でもiosはcancelled。記録のみのコミットはCIを省略。
- [描画](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49685954322) 成功。8474c22と比較し、短髪・交換ロングの水平に飛び出す前髪が解消。交換後の顔正面・側面では前髪が額に沿い、側頭部に細い遊び毛が残る。交換立位・ダンスと男性正面の表示を確認。着席背面の裾の広がりは縮小するも、横から見ると前裾が太腿に沿わない。静止画像だけでは動作中の貫通は判定できない。

## 2026-12-16 キャラクター作成の自由度と商用配布
- 前回2ebec02のNative CIはiOSも成功を確認（runtime/browser/android/iosすべて成功）。描画CIも成功。
- 顔の輪郭幅に加え男女の顎幅・鼻の突出・口幅を実メッシュと表情ターゲットに適用。肌・靴の色調とボトムス個別色、交換ロングヘア全体の長さ調整を追加。旧保存値の既定動作、元のVRMトポロジー、骨格、UV、テクスチャを保持する設計。プレビュー再ロード判定、実メッシュ・表情・色・髪テスト、描画CIを追加。
- 公式pixiv個別ページで旧ベータ版 Shibu/Shino/Fumiriya のCC0を再確認。追加素材・追加依存関係なし。アプリ内素材出典・利用条件の表示と CreatorAnatomy.md の配布確認事項を追加。現行一般サンプルにCC0を拡張解釈しない。CC0は商標等を放棄しないため正式配布時に別途確認する。
- 最初のae37a89のruntimeは129件中128件成功、新規顔テストでBufferとUint8Arrayの型違いによるassert失敗。両者をBufferに揃え、ロングの表示百分率と軸方向長さ倍率も一致させた。修正 [fd1a64e](https://github.com/ifromjapan2002-debug/memewalker/commit/fd1a64e747c57dcf24559545020e889a98d81ce1) の [Native](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49690733105) は129/129テスト・build、browser、iOS成功。Androidは初回Maven Central HTTP 429で依存解決失敗、同一コミットのジョブ再実行で成功。全ジョブ成功を確認。 [描画](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49690733075) も成功。
- 同一CI画像の目視: 女性の顎幅・口幅等の変化、編集後の笑顔、男性の顎の細さ、肌/ボトムス色、交換ロングの側面での伸長を確認。顔の差は控えめで鼻は正面画像だけでは判断困難。着席時の前裾・動作中の貫通は未解決。実機・他VRMビューアー・極端な体型編集の検証は未実施。

## 2026-12-16 男性の髪型・衣装独立交換
- pixiv公式の旧ベータCC0一覧で HairSample_Male を確認。固定mirrorの実ファイル（18,481,892 bytes、Git blob 46e8c583ce5df3b8ee167141b59ba3ad583a2687）を取得し、内部metaのCC0・商用Allowを照合。詳細な出典は CreatorAnatomy.md に記録。
- 元のFumiriyaの顔・人体・人型骨格・表情を保ち、流し髪（8つのSpring Boneグループ）とパーカー・パンツ・靴（フードと紐の2つのSpring Boneグループ）を独立交換する。旧男女の設定・保存を維持するため男性専用設定IDを追加。衣装は骨格位置でフィットさせる試作。
- creator-donor-build.mjs で不要な顔/肌/画像を省き、同梱用男性ドナーを18.48MB→5.02MBに削減。全3パターンの出力が元ドナーを使用した場合とバイト単位で同一。新規依存・有料素材なし、アプリ内出典表示更新。素材のCC0は商標等や配布条件全般を保証しないため引き続き確認する。
- ローカルの関連テスト6件・構文確認成功。初回 [a116995](https://github.com/ifromjapan2002-debug/memewalker/commit/a116995ee2a64062b493160df91058628940dc43) の [Native](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49692916326) は132/132・build・browser・Android APK・iOSすべて成功、[描画](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49692916344) も成功。しかし実画像でパンツ前面と側面の大きな肌貫通を発見（立位・着席・ダンス）。髪は顔正面で自然な毛束を確認。衣装交換時のみ、腰位置+10cmより下の被覆肌三角形を非描画にし、脚・足の貫通を抑制する。顔・手・首・上半身・肌UV/素材/骨格/ウェイト・衣装形状を維持。関連2テスト成功。修正115305bのNativeは旧テスト側のassert（肌プリミティブ完全一致）で失敗。テストを本来の `creator-authored.test.js` へ統合した [2848691](https://github.com/ifromjapan2002-debug/memewalker/commit/2848691bd7d164dbd3c1863bd5b788b5609dba73) の [Native](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49694586990) は132/132テスト・build・browser・Android・iOSすべて成功。修正後の [描画](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49694586996) も成功を確認。立位前・側・背、着席側面、ダンスで脚・太腿の大きな肌貫通は解消。流し髪の顔画像も確認。一部ポーズでは袖や裾の細かな接触・動作中の貫通は未検証。

## 2026-12-16 男女の目の実メッシュ編集
- 既存CC0 Shibu/Fumiriyaの白目材質から左右別の中心・範囲を測定。目の横幅（最大約±14%の局所変形）、縦幅（±20%）、目尻の角度（外向きYシア）を独立操作可能にする。目・まぶた・周辺の皮膚・表情形状に連続した変形を適用。中心線やこめかみへ向けて減衰し、目の回転骨・UV・テクスチャ・ウェイト・他メッシュは保持。新規素材・依存・有料APIなし。眼球の動作中の厳密な一致は未確認。
- 新しい authoredEyeWidth / authoredEyeHeight / authoredEyeTilt を既定値0で追加。従来生成モデルの目の設定・古い保存データ・プリセットを維持。著作済みVRMだけ再読込し、保存・Undoに対応。男女実ファイルで各設定の正負と3軸8極端組合せ、既存顔設定との組合せ、表情デルタ・骨格・他メッシュ保持をローカルテスト。描画CIに男女の目編集・閉眼を追加。
- [12c444f](https://github.com/ifromjapan2002-debug/memewalker/commit/12c444f4b199f9cdfd4192594be1dd4618bd82ca) の [Native](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49696076351) は135/135テスト・build、browser、Android APK、iOSすべて成功。[描画](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49696076433) も成功。目視で女性の目の拡大・男性の目の細さと目尻低下を確認。両者の閉眼画像で大きな白目・瞳の残りや瞼の隙間は見られない。女性の前髪・男性の前髪は一部の眼周辺を覆う。静止画像の評価であり、視線移動中・極端な全組合せの描画・端末試験は未実施。男性の髪/衣装同時交換と極端な目設定のVRM生成・骨格/メッシュ構造保持も別途ローカルで確認。

## 2026-12-16 男女の実メッシュ体型編集
- pinned Shibu/Fumiriya、Shino、HairSample_Maleの順に元ファイルのGit blobハッシュを確認。既存CC0のみ・追加素材や依存なし。肩幅、ウエスト、脚の長さの3独立設定（authoredShoulders / authoredWaist / authoredLegLength、既定0）を男女に追加。
- `creator-authored-body.js` は体型の連続 rest-space 変形を、パーツ交換・髪長編集の後に肌、衣装、髪、表情ターゲット、法線、骨格の相対移動、逆バインドの移動、spring collider中心/近似横断半径に一貫して適用。既存の骨ID、UV、ウェイト、テクスチャ、インデックスを保つ。脚長編集で基準身長が変わる分だけシーンの一様倍率を補正。旧保存・従来生成モデルの挙動維持。
- 実ファイル・元/交換衣装での正負の体型設定、肩の骨幅、腰の頂点幅、表示身長保持、脚長比、骨/逆バインドの整合、素材/ウェイト維持を確認するローカル1テスト成功、保存・Undo・プレビュー判定7件成功。新規CIに女性の交換衣装での立位・着席、男性の交換衣装での立位・ダンスを追加。造形の変形法は布の再縫製ではなく、動作中の衝突・裾・端末速度未確認。
- push CIの結果は未確認。

## 2026-12-17 ヒップ幅を独立編集
- 基準 [e8fc306](https://github.com/ifromjapan2002-debug/memewalker/commit/e8fc306b89d560773546b849811df4772b04da84) の [Native CI](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49700475602)・[描画CI](https://github.com/ifromjapan2002-debug/memewalker/actions/runs/49700475588) は成功。前回の体型編集画像4枚を目視。男女の衣装交換・立位・ダンスは表示。着席側面では女性の前裾が太腿に沿わない点が残る。
- 男女CC0実メッシュの「体型」に「ヒップ幅」を追加。腰から膝手前にかけて横幅のみを連続変形し、衣装・肌・骨格・コライダーも同じ変形に追随。旧保存データの既定値は0、元素材と依存は不変更。
- 男女の元衣装・交換衣装で変形方向と範囲、保存・Undo、プレビュー更新を確認。ローカル137テスト・ビルド成功。描画CIの男女パターンはヒップ幅の両端を含む。実機確認と着席スカート修正は別課題。

## 未解決と次回の作業（順序）
1. 最新HEADのCIを確認。今回の体型編集の立位・着席・ダンス画像を確認。目線移動と連続表情変化の整合を実機で点検。記録のみのコミットは [skip ci] を利用。
2. キャラ作成の自由度を優先し、次に男女の頭身・腕長など体型編集の拡充と髪型・衣装の種類の追加（適合CC0または自作のみ）を設計する。着席時の前裾も継続。元衣装・交換衣装の前側スカートボーンと頂点ウェイトを確認し、物理ON/OFF・座位移行中も比較。立位とダンスを維持し、半径だけで解決しようとしない。
3. `runtime/src/creator-authored-parts.js` の衣装フィット・必要なら肌の被覆境界の修正。男女の交換機能を維持し、女性・男性の衣装フィットと身体露出を確認する。
4. 実機でメモリ・ロード時間・フレームレート・AR/外部PMX/VRM/VMD/VRMA/複数キャラの回帰を確認する。CIは実機試験の代替ではない。

## 最小の参照先
- 機能・操作: [README.md](README.md)、[STATUS.md](STATUS.md)、[TEST_REPORT.md](TEST_REPORT.md)
- 素材・ライセンス・既知制約: [docs/CreatorAnatomy.md](docs/CreatorAnatomy.md)
- 編集/移植: `runtime/src/creator-authored.js`, `runtime/src/creator-authored-parts.js`, `runtime/src/creator.js`, `runtime/tests/creator-authored.test.js`
- テスト: runtimeで `npm ci`, `npm test`, `npm run build`。ブラウザ/実機ビルドは [Actions](https://github.com/ifromjapan2002-debug/memewalker/actions?query=branch%3Adevelopment%2Fastra-native) 参照。


## 2026-12-17 ヒロイン初期表示とパーツ選択
- 採用コンセプト（成人、160 cm、金髪ロング、紺ブレザー、スカパン）に向けた3D試作を追加。既存CC0の Shibu + Shino の実メッシュを編集。正式な設定画は未照合。現在の衣装は紺系の仮制服で、専用の長袖ブレザー、スカパン、顔・前髪・装飾の忠実な再現は未完。正式キャラと称さず素材出典を保持する。
- 起動・標準キャラに戻す操作では軽量化した試作を表示。初期表示のみ内蔵テクスチャを最大256pxに縮小して再梱包し、モーション・骨・VRM構造は維持。編集プレビュー／VRM出力は原解像度。読み込み失敗時の簡易表示だけは残す。
- キャラ作成で目5種・眉4種をアイコンから選択。目は独立スライダーの組み合わせ、眉は男女の眉専用頂点と表情差分を変形する。服は男女それぞれ2形状・追加2配色の着こなしカード。髪や服の造形は参照ゲームから流用していない。
- 最初期の「ミント」「あんず」「すみれ」等のカードを非表示。内部番号や旧保存データは維持し、保存一覧からは従来のキャラも再編集可能。
- ローカル npm test 140件、ビルド、Chromiumのキャラ作成とパッケージのスモーク（初期キャラ、1–8人、PMX/VMD、VRM/VRMA、保存、Androidブリッジの模擬試験）成功。全身と顔の描画を目視。iPhone実機は未確認。
- 次の造形優先: 採用画像を照合し、独自の紺ブレザー／スカパンと顔・前髪を詰める。既存CC0の形状を使う箇所と自作部位を記録。着席時の前裾、モバイル性能、全パーツ組合せを実地確認。

## 2026-12-17 採用設定画に合わせたWeb向けヒロイン第二稿
- 利用者提供の設定画を目視。成人・160 cm、緑の瞳、長い金髪、白パイピングの紺ブレザー、えんじのリボン、金のボタンと星、裾に白二本線のプリーツ、内側スカパン、紺の髪リボンとヘアピンを採用。参照画像は公開リポジトリや配布アセットに含めない。
- `creator-heroine-outfit.js` の紺ブレザー、シャツ前面、両袖・カフス、ラペル、ポケット、留め具、自作プリーツ／内側ショーツ、リボン、髪飾りを既存CC0骨格に装着。旧トップ・旧プリーツ・ドナーのクリップはこのプリセットだけ除去。顔・髪の基礎や靴・ソックスは引き続き各CC0出典に由来し、全造形が一からの新作ではない。髪は前髪の頂点形状と輪郭を調整。
- 新プリーツの裾は左右太腿のウェイトに連続して追従させる近似。完全な布シミュレーション・全姿勢での貫通防止は未実装。新しいVRMメタデータのタイトルでも既存のばね半径補正を適用し、前髪が浮き出す症状を抑制した。
- 同梱する元のCC0素材とMeme Walker自作衣装を分離。混成VRMは project COPYRIGHTへの参照を持つ Other ライセンスで出力し、元CC0素材の権利は変更しない。旧CC0プリセットの出力条件は不変。
- 利用者は当面Web版を希望。Safariの本人限定プレビューで確認し、ネイティブ配布・USB接続は案内しない。次はスマートフォンで前髪／顔の比較と、着席横から裾・袖の確認。正式版には顔造形、背面の髪スケッチ、紺ソックスと靴の細部をさらに合わせたい。

## 2026-12-17 ヒロインの接触・目・脚フィット修正版
- 指摘された浮きの原因は別パーツの貼り合わせと独立した重み。紺リボンを採寸した毛束の位置に移動し、ピン端を髪の前面に投影。首の内襟を頸部と胸の重みにブレンドし、袖を肩の内側から始め、ラペル／前面等の距離を縮めた。上着の下部も脚の初期屈曲に少し追随する。
- ヒロインの虹彩を薄緑の専用RGBAテクスチャに描き直し、上まぶたの角度・目幅・高さの既定値を変更。虹彩を変更しても旧CC0プリセットの素材、表情・視線ボーンは保持。著作権表示は前回の混成扱いを維持。
- スカパンの独立した筒に、不透明な腰／後ろパネルと股のつなぎを追加。脚口を短くして外スカートと重みの配分を合わせ、完全に覆われた既存肌の面のみ描画から除外。立ち／着席前側・横・後側／ダンスの静止フレームをChromiumで目視。全動作と体型の極端な組み合わせの貫通を保証しない。
- 「脚の太さ」スライダーを追加しヒロインの初期値だけを太めに。顔／胴は変えず、主に太腿～ふくらはぎに連続変形。基準メッシュ・試作は一覧から除外し、旧保存からの再編集／書き出しをChromiumで確認。旧IDを移動しない。
- ローカル npm test 142 件、修正版の関連テスト5件、ブラウザのクリエイター全体が成功。スマホ実機未確認。公開物は本人限定のWeb版で、採用画像自体は配布しない。

## 2026-12-17 肌・衣装初期値、目の間隔、髪型の追加
- ヒロイン初期肌色を左から2番目（#ffdfce）、髪飾りを「なし」、ウエストを少し細めに変更。既存のユーザー保存は変更しない。任意の髪リボンと星は自作制服の「髪」タブで切替。
- 男女の実メッシュで目と目の間隔を独立編集。目周辺の連続変形、表情ターゲット、左右の視線ボーンの静止位置と逆バインドを一緒に動かす。別途、目尻の角度・横幅・縦幅は従来どおり。目の形のクイック選択を5→7に。
- 女性の髪を5種に。短ボブは元のCC0ボブを短く整形、肩丈ミディアムと流し前髪ロングはCC0のShinoを加工。素材の出典は不変、既存のボブ／ロングの保存番号を維持。新しい選択はラベルだけでなく頂点が異なることをテスト。
- ブレザー前面の開口部を別メッシュにし、白シャツを内側へ配置。内側ショーツと外のプリーツは同じ生地色を使用。配色2つと、別形状の半袖シャツの着こなしを追加（女性8候補）。CC0既存服の形は変更なし。立位・テストしたポーズ以外まで衣装の完成を保証しない。
- Node 144テスト、Webエディタのプリセット・間隔と髪型切替を確認。iPhone実機未確認。Webサイトは本人限定。採用画像は同梱しない。

## 2026-12-17 顔・服・前髪の独立と、外部メッシュのWeb試写
- 服装切替で虹彩・ハイライトと一部前髪まで変わっていた原因を分離。虹彩は独立の材質設定、頭頂の毛束と髪飾りは独立の設定。旧自作衣装の保存は読み込み時に以前の外見を引き継ぐ。女性の全着こなしで顔頂点、虹彩PNG、表情バインド、髪頂点が同一であることを比較した。
- 女性の前髪5種と後ろ髪・横髪5種は独立。明瞭な前髪グループを後ろ髪の長さ変更から除外。既存CC0メッシュに局所変形を加える方式で、全組合せが別の新規素体ではない。顔に輪郭4・鼻3・口3の選択と既存微調整を併設。Miiと全面同等ではない。次の優先は組合せ・複数ポーズの形崩れを確認してからパーツ・比率設定を増やすこと。
- 外部生成APIは追加せず、私用Web版の `creator-web-entry.js` に端末内GLB/VRM試写を接続。GLBは静止形状／材質、対応VRMは組み込みの動作確認まで。外部モデルはキャラ作成パーツへ自動変換しない。[外部3D素材の作業フロー](docs/External3DWorkflow.md)。開発用・案内用にも提供者の設定画像を送信していない。
- Node・Chromiumで追加検証。iPhone実機は未確認。ネイティブインストールではなく本人限定Web版を使う。

## 2026-12-17 APIなしの制作パイプライン／検証した頭部パーツ
- 利用者の指示：AIは制作時だけ。アプリはAPIキー、生成ベンダーのアカウント、クラウド推論なし。Web版で先に確認。既存のCC0出典、顔・前髪・服の独立、旧保存互換を維持。
- `tools/creator-ai-draft.mjs` は公式TripoSRチェックアウト／導入済みPython環境／ローカル重みから、同梱されないGLB候補と権利未確認の記録を出すオプションの制作側アダプター。追加購読・従量課金なし。今回の環境にはGPUと推論依存がなく、実推論は行っていない。アダプターの契約は代替ランナーでテストした。設定画は外部に送っていない。
- `tools/creator-part-blender.py` は埋込GLBの入力・頭部小物候補の正規化、または自作レシピからの生成を行う。Blender実行でバレッタ（240頂点）・花のピン（912頂点）を制作・登録、別のGLB候補も取り込み試験。実行時は同梱済み形状を頭の固定点へ取り付ける。髪・衣装の自動リグ化や任意のAIモデル自動同梱は未対応。
- `runtime/creator-production.mjs` が出典・改変/商用/同梱/書出しの記録、SHA-256、形状・面数、承認状態と順序つきアセット一覧を確認。既知のCC0ベースのピン留めを維持。元画像やAI生成物に第三者の権利がない保証ではない。新規パーツの出典はUIとVRMメタデータで保持。未承認の候補は読み込まない。
- Webは `npm run build:web` で静的ファイル一式を再現できる。元素材の取得済みファイル/キャッシュと `MW_CREATOR_OFFLINE=1` でネットなしのビルドも可能。新しい髪飾りは初期状態には付けず、切替で表示。顔の輪郭プリセット6種と頬の丸み・あごの長さ・口の位置を追加。Mii全機能相当を宣言しない。
- Chromiumの電話幅でバレッタ/花ピンの装着、衣装変更時の髪飾り保持、前髪/後ろ髪の独立、GLB/VRM試写と外部URI拒否を確認。多姿勢・極端な組合せやiPhone実機は今後。衣装の自然な変形、輪郭を作れる造形範囲、服飾パーツの独立を優先。
