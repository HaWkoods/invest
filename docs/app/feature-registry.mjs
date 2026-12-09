const registry = [
  {
    "id": "bar.ohlcv",
    "definition_version": "0.1",
    "dependencies": [],
    "value_kind": "bar_series",
    "status": "implemented"
  },
  {
    "id": "trade.count",
    "definition_version": "0.1",
    "dependencies": [
      "bar.ohlcv"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "trade.turnover",
    "definition_version": "0.1",
    "dependencies": [
      "bar.ohlcv"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "trade.vwap",
    "definition_version": "0.1",
    "dependencies": [
      "bar.ohlcv"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "trade.rate",
    "definition_version": "0.1",
    "dependencies": [
      "trade.count"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "trade.volume_profile",
    "definition_version": "0.1",
    "dependencies": [],
    "value_kind": "distribution",
    "status": "planned"
  },
  {
    "id": "trade.interarrival",
    "definition_version": "0.1",
    "dependencies": [],
    "value_kind": "scalar_series",
    "status": "planned"
  },
  {
    "id": "price.return.simple",
    "definition_version": "0.1",
    "dependencies": [
      "bar.ohlcv"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "price.return.log",
    "definition_version": "0.1",
    "dependencies": [
      "bar.ohlcv"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "price.momentum",
    "definition_version": "0.1",
    "dependencies": [
      "bar.ohlcv"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "volatility.realized",
    "definition_version": "0.1",
    "dependencies": [
      "price.return.log"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "volatility.return_std",
    "definition_version": "0.1",
    "dependencies": [
      "price.return.log"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "price.true_range",
    "definition_version": "0.1",
    "dependencies": [
      "bar.ohlcv"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "volatility.atr",
    "definition_version": "0.1",
    "dependencies": [
      "price.true_range"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "ma.sma",
    "definition_version": "0.1",
    "dependencies": [
      "bar.ohlcv"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "ma.ema",
    "definition_version": "0.1",
    "dependencies": [
      "bar.ohlcv"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "ma.deviation",
    "definition_version": "0.1",
    "dependencies": [
      "bar.ohlcv",
      "ma.sma"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "band.bollinger",
    "definition_version": "0.1",
    "dependencies": [
      "bar.ohlcv",
      "ma.sma"
    ],
    "value_kind": "structured_series",
    "status": "implemented"
  },
  {
    "id": "oscillator.rsi",
    "definition_version": "0.1",
    "dependencies": [
      "bar.ohlcv"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "oscillator.macd",
    "definition_version": "0.1",
    "dependencies": [
      "ma.ema"
    ],
    "value_kind": "structured_series",
    "status": "implemented"
  },
  {
    "id": "volume.relative",
    "definition_version": "0.1",
    "dependencies": [
      "bar.ohlcv"
    ],
    "value_kind": "scalar_series",
    "status": "implemented"
  },
  {
    "id": "price.channel",
    "definition_version": "0.1",
    "dependencies": [
      "bar.ohlcv"
    ],
    "value_kind": "structured_series",
    "status": "implemented"
  },
  {
    "id": "book.spread",
    "definition_version": "0.1",
    "dependencies": [],
    "value_kind": "scalar",
    "status": "implemented"
  },
  {
    "id": "book.midpoint",
    "definition_version": "0.1",
    "dependencies": [],
    "value_kind": "scalar",
    "status": "implemented"
  },
  {
    "id": "book.relative_spread",
    "definition_version": "0.1",
    "dependencies": [
      "book.spread",
      "book.midpoint"
    ],
    "value_kind": "scalar",
    "status": "implemented"
  },
  {
    "id": "book.imbalance",
    "definition_version": "0.1",
    "dependencies": [],
    "value_kind": "scalar",
    "status": "implemented"
  },
  {
    "id": "book.depth_imbalance",
    "definition_version": "0.1",
    "dependencies": [],
    "value_kind": "scalar",
    "status": "implemented"
  },
  {
    "id": "book.weighted_midpoint",
    "definition_version": "0.1",
    "dependencies": [],
    "value_kind": "scalar",
    "status": "implemented"
  },
  {
    "id": "series.autocorrelation",
    "definition_version": "0.1",
    "dependencies": [
      "price.return.log"
    ],
    "value_kind": "scalar",
    "status": "planned"
  },
  {
    "id": "series.linear_slope",
    "definition_version": "0.1",
    "dependencies": [
      "bar.ohlcv"
    ],
    "value_kind": "scalar",
    "status": "planned"
  }
];
for(const x of registry){Object.freeze(x.dependencies);Object.freeze(x)}
Object.freeze(registry);
export {registry};
