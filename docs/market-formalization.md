# 市場の形式化と市場観測データ契約 v0.1（設計草案）
2026-12-10 初版。2026-12-15 以降は[制作規約 v2.0](production-rules.md)の公開範囲・保存制限を優先する。アプリへの入力を規定する。実装・査読済みの仕様ではない。

## 1. 数学的対象
銘柄集合 I、時刻集合 T、状態空間 M とし、市場の時間発展を M:T→M としてモデル化する。確率モデルでは M_t(ω) とする。銘柄別に価格・板・約定・公表済み財務・ニュース等を成分とし、市場指数等の外部環境も別銘柄/系列として扱える。観測 O_j は市場の状態または履歴から画面・配信等の情報を生成する写像とみなす。観測は一般に非単射であり、同一観測を与える異なる市場状態が存在する。観測の復元・抽出と統計的推定を分離する。
時刻 t までに利用可能な観測を Y_j とすれば情報系は F_t^obs=σ(Y_j: availability_j≤t) と考える（厳密には到着事象と観測時刻も含む）。可用時刻が不明なら過去時点の検証には採用しない。市場の全情報や将来情報と同一視しない。
入力 D → 検証・正規化 V(D) → 特徴量 φ(V(D)) → 各理論の仮定・入力条件の評価 → 戦略候補・評価。観測JSONに分析結果・売買推奨・推定勝率を書き込まない。画面表示の指標は観測値として別途格納できるがアプリ再計算と区別する。

## 2. 共通エンベロープ
schema_version: "0.1"; dataset_kind: observed / synthetic / mixed（初期は混合を避ける）; analysis_as_of: 分析基準時刻 ISO8601 または null（不明）。
instruments[]: id（パケット内識別子）, code（文字列）, venue（市場/取引所、MIC等、未確認null）, currency（ISO通貨等）, quantity_unit（share等）, lot_size（整数またはnull）。市場・通貨・銘柄を分離。価格や数量の制度的制約は時点付き外部データで検査し、画像にない値を仮定しない。
sources[]: id, kind (screenshot / csv / api / manual / disclosure / other), label（画面名/資料名、必要なら公開URLを別フィールドで）, captured_at, received_at（ISO8601またはnull）, delay（realtime / delayed / unknown）。取得時刻と市場時刻を区別。realtime は確認できる場合のみ。
observations[]: id, kind, instrument_id（対象ID、全体イベントの場合null）, source_ids[], market_time, available_at, data, field_notes[]。同一kindの複数観測を許し、複数銘柄・複数画面を単一パケットに統合できる。画像の時刻が異なる場合も別観測のまま。上書き・平均化を勝手にしない。
market_time: {value: ISO8601 or null, precision: second/minute/date/unknown, basis: displayed/user_provided/source_metadata/unknown, raw: 表示文字列or null}。日付のみの場合 value は YYYY-MM-DD も許容する。日付が不明なら時刻だけの表示は raw に残し value=null。分精度の :00 は秒精度を意味しない。利用可能になった最初の確認時刻 available_at は市場時刻・取得時刻と別に記す。未来時点の検証で先読みしない。
金額・価格・率は十進文字列（例 "350.5", "-0.02"）、割合は原則1基準（0.05=5%）。株数等は非負整数（不明null）、JS安全整数を超える数量は別仕様で十進文字列化するまで受理しない。単位・倍率を明示し、原表示も必要に応じ field_notes に保存。NaN/Infinity 禁止。全てを浮動小数に変換して丸めない。

## 3. データ種別（v0.1設計）
quote: last_price（直近約定値、気配値と異なる）, previous_close, open, high, low, volume, turnover, vwap。画面表示のみ。日中範囲等の期間を明記、出来高の期間・売買代金の通貨を区別。
order_book: session_phase（continuous/auction/halted/closed/unknown）, aggregation（price_level/order/unknown）, coverage（partial/full/unknown）, best_bid_confirmed, best_ask_confirmed（true/false/null）, bids[]（価格降順）, asks[]（価格昇順）, over_quantity, under_quantity。各レベル {price,quantity}。板外集計の意味は提供元に依存するため原ラベル・定義を添え、明示価格水準に足さない。注文数は確認できる場合のみ。最良気配が欠けている場合は最上位表示価格を最良気配とみなさない。板の交差・ロックは状況・時刻に依存し、削除せず検査警告にする。空配列と欠測nullを区別。
trades: coverage（partial/full/unknown）, trades[]（trade_time,price,quantity,aggressor_side=buy/sell/unknown,sequence_id|null）。買い/売り方向が画面上で定義されている場合のみ読み取る。上昇色/下降色から決めない。時間同値の順序を推測しない。
order_events: events[]（event_time,sequence_id,event_type=add/cancel/execute/modify/unknown,side,price,quantity等）。実際のイベントログ専用。複数板画像から注文追加・取消・約定を一意に復元しない。連続スナップショットから計算する定義のOFIは別のデータ要件を定める。
bars: interval（ISO8601 duration または取引日単位）, adjustment（raw/split_adjusted/total_return_adjusted/unknown）, bars[]（start,end,open,high,low,close,volume,is_complete）。未確定足は false、判別不能null。欠測足を補間しない。チャート画像から正確なOHLCを読み取れない場合はnull。視覚的な概算は field_notes で推定と明示し、厳密な時系列モデルの既定入力から除外。
financials: metrics[]（metric_id, label, value, unit, currency|null, scale, period_start|null, period_end, period_type, announced_at|null, consolidated|null, basis=actual/forecast/unknown, revision|null）。売上高・営業利益・EPS・純資産・キャッシュフロー等を区別。期末時点と公表時点を分け、通期と四半期、連結と単体、実績と予想を混同しない。通貨と倍率は明示し、決算資料の単位を保存。
displayed_indicator: name, parameters, value, unit, interval, definition|null。画面上の移動平均等を保存する場合のみ。アプリの計算済み指標と区別。
event: category, title, published_at, effective_at, public_url 等。発表された時点と実施時点を区別し、未確認情報は未確認として扱う。
別ファイルの investor_context（資金、建玉、取引制約、許容損失など）は市場観測に含めず、必要に応じて非公開で管理する。

## 4. 観測精度と欠測
値が存在することと真であることは同義ではない。値が明瞭な直接転記なら field_notes は不要（既定 status=transcribed）。例外は data を根とするJSON Pointerで {path,status,raw?,lower?,upper?,note?} と記録する。status: transcribed/approximate/ambiguous/not_visible/not_provided/user_corrected。approximate は読み取り概算であり、モデル推定は入力に含めない。曖昧な候補は原則値null、原文・候補をnoteに記録。読取不能・表示なし・未入力はnullと理由を残す。明示的にゼロなら0。省略はその項目の観測を宣言していないこと、[]は対象範囲内で空と確認したこと。配列要素の欠測は値nullまたは不明な範囲として記録。AIの主観的信頼度を確率とみなさない。訂正後も元データ・出典を追跡可能にする。
観測パケット単位の重複は同一ソース・時刻・内容・シーケンスを比較して検出する。ただし個々の約定は時刻・価格・数量が一致しても削除しない。矛盾値は保留し、人間の確認を求める。金融口座・注文番号・個人情報は取り込まない。

## 5. 特徴量と理論の境界
最良売買価格 b,a と各数量 q_b,q_a が同じ板スナップショットで確定しているとき、スプレッド a-b、仲値 (a+b)/2、静的最良気配不均衡 (q_b-q_a)/(q_b+q_a)、数量加重仲値の簡易指標 (a q_b+b q_a)/(q_b+q_a) を計算可能（分母>0、通常の非交差板に限定）。最後の量は一般のStoikovマイクロプライス推定器と同一ではなく、将来価格の推定精度を保証しない。指定深度kの不均衡は両側k水準が確認できる場合に別計算。単一静止画では動的OFI、約定確率、収益性、モメンタムの安定性を識別できない。時系列が必要な理論では観測頻度・期間・欠測・調整方法・未確定足を検査し、不足なら判定不能。
各特徴量には feature_id、値/単位、算出式・実装版、参照観測ID、対象期間、前提条件、欠測理由を保持する。出力の theory_assessment は theory_id, applicability (candidate/inapplicable/undetermined), reasons, missing_inputs, assumptions, validation_status を持つ。candidate は計算・検討可能という意味で収益性や勝率ではない。戦略生成と評価は別レイヤー。

## 6. ChatGPTによる抽出規約
画像の銘柄・画面種別・表示時刻・単位・表示範囲をまず特定。複数画像は source_id を分離。画面で確認した数値のみ転記。日付や銘柄の同一性はユーザーの明示情報がない限り推測で埋めない。売板/買板を色だけで判別しない。時刻の異なる観測を同時刻に変更しない。欠測・概算・矛盾を明示。関連する画像・ティックCSV・日足CSV・資料等を単一の観測JSONに統合し、通常はファイルへのダウンロードリンクのみを返す。重要な入力上の問題は付記する。観測値の転記・正規化・構造検査以外の分析計算はアプリに委ねる。元のCSV全行と掲載順を保持し、約定順が未確認の場合に sequence_id を推測しない。詳細は [共通作業指示](../AGENTS.md)。
初期サンプルは examples/market-observation.example.json。架空データのみ。仕様は今後実画像で試験し改訂する。JSON Schema と初期入力検査コードを docs/app/ に実装した。実画像・ティックCSVの抽出試行は実施したが、正式な統合入力・ブラウザ受入試験は未完了。実装上の制約・使用方法は [入力システム仕様](market-input.md) を参照。

## 7. 当面の入力対象
デイトレードのテクニカル分析を優先し、quote・order_book・trades・bars を中心に受け入れる。財務等の既存観測種別は維持し、初期分析の必須項目とはしない。観測データ契約のバージョンは本方針変更では変更しない。

## 8. 派生データの形式化
観測から時系列・特徴量を計算する仕様は [市場特徴量の数学的形式化](feature-formalization.md) に分離する。観測データと派生結果は別管理し、元のJSONを変更しない。

## ファイルによる補助入力（共有・利用が許諾された資料に限定）
CSVはアプリに直接入力する運用を優先。ChatGPTは画像等の非構造化資料から板・気配・財務情報等を観測JSON化する。CSVをチャットに送った場合は従来どおり単一の観測JSONへの変換依頼として扱う。アプリがCSVとJSONを統合するが、異なる約定観測を無断合算しない。CSVから始値・終値・高安・出来高・売買代金・VWAP等を派生値として別管理し、収録完全性不明なら観測行に限定する。前営業日の確定終値・板・制度情報を推測しない。
