# 工程2.4 窓統計量・複合指標 v0.1
2026-12-10。既存の観測Schema v0.1を維持し、派生結果形式にstructured_seriesを追加。定義は feature-definitions.md に従う。9種追加、26/30接続。

## 設定と依存
sma_window=20（SMA・乖離・ボリンジャーで共有）、ema_window=20、atr_window=14、rsi_window=14、macd_fast=12、macd_slow=26、macd_signal=9、volume_window=20、channel_window=20、bollinger_k="2"（十進文字列）。窓は1〜500、バンドは2以上、MACD fast<slow、k≥0。単一時間幅・観測コンテキストは維持。MACDのfast/slow EMAを計算設定別に result:ma.ema@N として展開し、通常EMAが同じ設定で要求された場合は共有する。signal EMAはMACD列に対する内部再帰。任意の複数パラメータ依存グラフ一般化は未実装。同じSMAの異なる窓を同時要求する場合は別呼出。

## 数学的規約
SMAは算術平均。EMAは最初のn点のSMAで初期化しα=2/(n+1)。ATR・RSIはWilder係数1/n。ATRはTRの連続n点、RSIは終値差の連続n点で初期化。RSIは0〜100、G+L=0なら未定義。MACDはfast EMA−slow EMA、signalはそのEMA、histogramは差。相対出来高の分母と価格チャネルは直前n足（現足除外）。ボリンジャーはSMA±k×窓内母標準偏差。
既定は終了・完全収録・等幅・同一連続区間。欠測で再帰の状態を切断し、十分な連続点が揃ってから初期化。観測行に限る探索モードは明示。順序不明による終値欠測等を補完しない。価格チャネルは現足の価格を使わないが、出力位置は終了した等幅足に限定。各点に使用した元行番号、範囲、品質、理由を保持。

## 数値・結果
有理数による厳密計算（EMA・Wilder平滑を含む）。ボリンジャー上下限のみ、厳密な分散と係数の積の平方根をbinary64近似に変換して計算。近似誤差上界は未保証。複合指標は構成要素別品質を保持し、MACD本体をsignalの初期化まで隠さない。series容器のdefinedと各点のdefinedは異なる。再帰は最大2000連続点、来歴展開の計算量を抑える保守的な予算200万件を上限とする（累積参照の重複を含む）。超過はCAPACITY_LIMITとして全結果を保留、黙って途中再初期化しない。大量ティックのMACD等ではこの制約に達しやすい可能性があり、2.5では来歴の圧縮と負荷確認を優先する。

## テスト
保存候補からコード・テストを読み戻し、開発時JavaScript環境で新規34件、既存102件通過。旧SMA未実装テストは実装後の厳密モード欠測テストへ更新。node scripts/test-window-features.mjs、test-basic-features.mjs、test-feature-engine.mjs、test-tick-aggregation.mjs。保存済みNodeスクリプトそのもの、標準Schema検査器、ブラウザ、実市場データ・大規模負荷、独立査読、実証は未確認。

## 継続
未実装4種: trade.volume_profile、trade.interarrival、series.autocorrelation、series.linear_slope。日足独立入力、実取引カレンダー、UI・実機検証・永続保存も後続。


## 工程2.5の拡張
compact_provenance=trueで元行番号を半開範囲に圧縮可能。数値・参照集合を維持し、架空12,000行で確認。詳細は [Webアプリ統合](app-integration.md)。