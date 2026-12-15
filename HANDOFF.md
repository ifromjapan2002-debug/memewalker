# Meme Walker — 開発引継ぎ

更新: 2026-12-16 (JST) / branch: `development/astra-native`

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

## 未解決と次回の作業（順序）
1. 最新HEADのNative CI・Creator visual checksを確認。失敗時は該当ジョブのログのエラー部分だけ取得し、最優先で修正する。
2. Creator visual checksのartifactから swap-hair-front/side/back, swap-outfit-front/side, swap-both-front/seated/dance, male-front/side/back/face/dance を目視比較。衣装の肌欠け・貫通、髪と頭部の境界、座位・動作時の破綻を記録する。CI成功だけでは視覚的品質を保証しない。
3. `runtime/src/creator-authored-parts.js` の衣装フィット・必要なら肌の被覆境界の修正。女性の交換機能を維持し、男性の独立交換は適合するCC0ドナーと検証方法を確保してから着手する。
4. 実機でメモリ・ロード時間・フレームレート・AR/外部PMX/VRM/VMD/VRMA/複数キャラの回帰を確認する。CIは実機試験の代替ではない。

## 最小の参照先
- 機能・操作: [README.md](README.md)、[STATUS.md](STATUS.md)、[TEST_REPORT.md](TEST_REPORT.md)
- 素材・ライセンス・既知制約: [docs/CreatorAnatomy.md](docs/CreatorAnatomy.md)
- 編集/移植: `runtime/src/creator-authored.js`, `runtime/src/creator-authored-parts.js`, `runtime/src/creator.js`, `runtime/tests/creator-authored.test.js`
- テスト: runtimeで `npm ci`, `npm test`, `npm run build`。ブラウザ/実機ビルドは [Actions](https://github.com/ifromjapan2002-debug/memewalker/actions?query=branch%3Adevelopment%2Fastra-native) 参照。
