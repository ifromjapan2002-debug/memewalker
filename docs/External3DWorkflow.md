# 無料の外部3D素材を試す
1. 自分が利用の権利を持つ素材からモデルを作り、埋め込みのGLBとして保存する。既存キャラや第三者の設定画を許可なく使わない。設定画・生成素材の外部公開や学習利用について、使うサービスの規約も確認する。
2. 初期造形には [Meshy Free](https://help.meshy.ai/en/articles/15696428-what-is-included-on-the-free-plan) が使える。確認時点では無料のダウンロード対象は Meshy 6 Lite の未テクスチャモデルに限定。出力は CC BY 4.0、利用時は出典・ライセンス・改変の表示を残す。無料プランにAPIはなく、[Blenderへの自動送信](https://www.meshy.ai/integrations)も有料。手動で書き出す。
3. [Blender VRMアドオン](https://extensions.blender.org/add-ons/vrm/) で、動かすための人型骨格、表情用モーフ、髪・服の分割、MToon、各ポーズでの貫通を調整。AI出力をそのままキャラクリの交換パーツにはしない。
4. 私用Webプレビューの「外部GLB・VRMを試す」で端末のファイルを選ぶ。処理はローカル。GLBは形・素材の確認、対応する人型VRMは動作の試写も可能。読み込みだけではアプリへの同梱、保存、公開、顔や衣装を編集できるベースへの自動変換は行わない。

生成サービスのAPIキー・追加費用・人物画像の送信は不要。外部モデルは素材ごとの利用条件を保持する。

## ローカルAIから同梱用パーツまで
生成AIは開発機での下書き専用。アプリにはAIやAPIキーを入れない。

- **手元で生成（任意）:** [公式TripoSR](https://github.com/VAST-AI-Research/TripoSR) のコード・重みはMIT。依存関係を入れた公式チェックアウトとローカルの config.yaml／model.ckpt を使い、node tools/creator-ai-draft.mjs --help の手順でGLBの下書きを作る。通常設定で約6GBのVRAMを使い、CPU設定もあるが遅い。準備済みのグレー背景画像（入力の権利を確認）を指定。Hugging Faceのオフライン設定を使い、設定画を外部に送信しない。ツールのMITとは別に入力・出力の権利が必要。結果は候補フォルダに留まり、アプリの素材一覧には登録しない。
- **整形:** Blenderで造形、MMD風の陰影、形の自然さを確認。小物を対象に、Blenderのバックグラウンド実行で tools/creator-part-blender.py に --glb SOURCE.glb --output candidate.json --width 0.040 を渡す。埋め込みGLBのみ受け入れ、頭固定の部品へメートル基準で正規化。髪・衣装を自動でリグ／交換パーツにする機能はまだない。
- **出荷審査:** node runtime/creator-production.mjs candidate candidate.json は形状・寸法・面数の検査だけ。採用前に素材出典、元画像と生成物の商用利用・改変・同梱配布・VRM書き出しの条件、体型／髪型と姿勢の組合せを確認。CC BYは出典・ライセンス・改変表示を配布物にも残す。条件不明の素材や第三者のロゴは同梱しない。
- **登録・配布:** 確認済みの部品だけを runtime/assets/creator-parts/catalog.json に末尾追加し、SHA-256・権利の根拠・目視確認を記録。node runtime/creator-production.mjs index で一覧を生成。ビルドはハッシュ不一致、出典欠落、権利範囲不足で停止。既存番号は変更しない。この検査は法的判断を代替しない。
- **Web版:** runtime ディレクトリで npm run build:web -- /path/to/dist。素材を同梱し、実行時のAI通信は行わない。既存CC0の元ファイルを入手済みの場合、既存の MW_CC0_*_FILE と MW_CREATOR_OFFLINE=1 を指定するとビルド時も外部取得を拒否する。

今回同梱した細いバレッタと花のピンは、既存のキャラクターや生成サイトから移植したものではなく、Meme Walker用のレシピからローカルBlenderで作った実メッシュ。権利条件を記録した実ファイルで経路を検証し、TripoSRの実推論は別工程として残す。服・髪パーツの自動骨格合わせは今後の課題。
