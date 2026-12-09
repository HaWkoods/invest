# 市場特徴量の初期定義台帳 v0.1
2026-12-10。第2段階の設計。30定義のレジストリと26特徴量の初期接続を実装。実証・独立査読は未実施。[市場特徴量の数学的形式化](feature-formalization.md) に従う。IDは実装用の仮IDであり理論ノートIDとは別。以下の式は初期版で採用する定義であり、収益性・予測力の根拠を意味しない。

## 共通条件
C_t,H_t,L_t,V_t は指定した時間幅・価格調整・銘柄・市場・単位が一致する、終了かつ完全収録された足の値。厳密モードで欠測がある窓は計算不能。初期版の分足指標は同一連続取引区間内で評価し、昼休み・日跨ぎの連結は別設定とする。日足の窓は取引日カレンダー上の連続する足。既定では未確定足・概算値を使わない。観測行だけの計算は別scope。窓長nは正整数で、分散・相関等には必要な追加条件を課す。

## A. 約定・時間足
| ID | 量 | 定義・条件 |
|---|---|---|
| bar.ohlcv | 時間足 | 形式化 §5–6。フィールド別品質。時間幅と原点を必須とする |
| trade.count | 約定数 | 区間内の確認済み約定行数。観測範囲の保証なしでは市場全件数としない |
| trade.turnover | 売買代金 | Σ p_i q_i。価格×数量の単位 |
| trade.vwap | VWAP | trade.turnover / bar.volume、正の分母 |
| trade.rate | 約定頻度 | trade.count / 区間秒数。対象区間全体の収録を要求 |
| trade.volume_profile | 価格帯別出来高 | 各価格区間に属する q_i の和。価格帯境界を明示 |
| trade.interarrival | 約定間隔 | 確認済みの連続約定の時刻差。表示精度を超える精度を主張しない |

## B. 価格・リターン・変動性
| ID | 量 | 定義・条件 |
|---|---|---|
| price.return.simple | 単純収益率 | C_t/C_{t-1}−1。正の価格、連続足、単位・調整一致 |
| price.return.log | 対数収益率 | log(C_t/C_{t-1})、同上 |
| price.momentum | モメンタム | C_t/C_{t-n}−1。連続する n+1 足 |
| volatility.realized | 実現変動性 | sqrt(Σ r_i²)、r_i は固定幅対数収益率。非年率換算、n個の収益率。二次変動の推定性能は別問題 |
| volatility.return_std | 収益率標準偏差 | sqrt(Σ(r_i−平均r)²/n)。初期版は窓内母標準偏差の定義、n≥2 |
| price.true_range | TR | max(H_t−L_t, abs(H_t−C_{t-1}), abs(L_t−C_{t-1}))。連続する前足 |
| volatility.atr | ATR | 初期版はWilder平滑: 最初のn個のTRの算術平均を初期値、以後 ((n−1)ATR_prev+TR)/n。nと初期化位置を保持 |

## C. 窓統計・複合指標
| ID | 量 | 定義・条件 |
|---|---|---|
| ma.sma | 単純移動平均 | (Σ C_i)/n |
| ma.ema | 指数移動平均 | α=2/(n+1)、最初のn足のSMAを初期値、以後 α C_t+(1−α)EMA_prev |
| ma.deviation | 移動平均乖離率 | C_t/ma.sma−1、分母>0 |
| band.bollinger | ボリンジャーバンド | ma.sma ± k sqrt(Σ(C_i−ma.sma)²/n)、k≥0、n≥2 |
| oscillator.rsi | RSI | 価格差ΔCの正負部分をWilder平滑（初期n差分の算術平均、以後係数1/n）。100 G/(G+L)。G+L=0ならnull、片側のみ正なら0または100。n+1足以上 |
| oscillator.macd | MACD | EMA_fast−EMA_slow、fast<slow。signalはMACD列のEMA、histogramはMACD−signal。EMA初期化規則は同上 |
| volume.relative | 相対出来高 | V_t / mean(V_{t-n},…,V_{t-1})。直前n足の平均、正の分母、n+1足 |
| price.channel | 価格チャネル | 直前n足の最高値・最安値（現足を除外）。将来情報を使わない |

## D. 板
単一の同時刻スナップショットで、価格水準集計、最良気配両側の確認、正価格・正数量、通常の非交差板 b<a、取引段階 continuous を確認する。状態が不明なら通常板指標の厳密モードは保留。取引時刻・鮮度が不明なら現在の気配とは断定しない。探索モードでは検証可能な代数量を「表示板上の記述値」として別scopeで返してよいが、交差・ロック時は通常板指標と混同しない。
| ID | 量 | 定義・条件 |
|---|---|---|
| book.spread | スプレッド | a−b（T-0006） |
| book.midpoint | 仲値 | (a+b)/2 |
| book.relative_spread | 相対スプレッド | book.spread / book.midpoint |
| book.imbalance | 静的板不均衡 | (q_b−q_a)/(q_b+q_a)（T-0015） |
| book.depth_imbalance | 深度kの不均衡 | 両側の確認された上位k価格水準の数量和 B,A に対し(B−A)/(B+A)。不足水準を0にしない、OVER/UNDERを混ぜない |
| book.weighted_midpoint | 数量加重仲値 | (a q_b+b q_a)/(q_b+q_a)。一般のStoikovマイクロプライスと区別（T-0017の前段） |

## E. 時系列統計（後続）
| ID | 量 | 定義・条件 |
|---|---|---|
| series.autocorrelation | 標本自己相関 | 同一のn個の収益率から平均を引き、Σ_{t=k+1}^n (r_t−m)(r_{t-k}−m) / Σ_{t=1}^n(r_t−m)²。1≤k<n、正の分母 |
| series.linear_slope | 線形回帰の傾き | 足の番号x_i、終値y_iに対する Σ(x_i−平均x)(y_i−平均y)/Σ(x_i−平均x)²、n≥2、単位は価格/足 |

AR/ARMA、GARCH、平均回帰パラメータ推定・検定、変化点検出、OFI、約定確率、最適停止等は、入力条件と推定法の独立仕様を作成してから実装する。静止板からOFIを生成しない。特定の技術指標の値だけから平均回帰・トレンドの存在を断定しない。


実装状態は [工程2.2](feature-engine.md) と feature-registry.mjs を参照。

[工程2.3の実装と計算条件](basic-features.md)。

[工程2.4の実装と計算条件](window-features.md)。