import '../core/format.dart';

double _d(dynamic v) {
  if (v == null) return 0;
  if (v is num) return v.toDouble();
  final s = v.toString().trim();
  if (s.isEmpty) return 0;
  return double.tryParse(s) ?? 0;
}

int _i(dynamic v) {
  if (v == null) return 0;
  if (v is int) return v;
  if (v is num) return v.toInt();
  return int.tryParse(v.toString()) ?? 0;
}

enum InstType { spot, swap }

extension InstTypeX on InstType {
  String get api => this == InstType.spot ? 'SPOT' : 'SWAP';
  String get label => this == InstType.spot ? '现货' : '永续';
  String get englishLabel => this == InstType.spot ? 'SPOT' : 'PERP';
  bool get isSwap => this == InstType.swap;
}

class Instrument {
  const Instrument({
    required this.instId,
    required this.type,
    required this.base,
    required this.quote,
    required this.settle,
    required this.tickSz,
    required this.lotSz,
    required this.minSz,
    required this.ctVal,
    required this.ctMult,
    required this.ctValCcy,
    required this.state,
  });

  final String instId;
  final InstType type;
  final String base;
  final String quote;
  final String settle;
  final String tickSz;
  final String lotSz;
  final String minSz;
  final String ctVal;
  final String ctMult;
  final String ctValCcy;
  final String state;

  factory Instrument.fromJson(Map<String, dynamic> j, InstType type) {
    final parts = (j['instId'] ?? '').toString().split('-');
    final base = (j['baseCcy'] ?? '').toString().isNotEmpty
        ? j['baseCcy'].toString()
        : (parts.isNotEmpty ? parts[0] : '');
    final quote = (j['quoteCcy'] ?? '').toString().isNotEmpty
        ? j['quoteCcy'].toString()
        : (parts.length > 1 ? parts[1] : '');
    final settle = (j['settleCcy'] ?? '').toString().isNotEmpty
        ? j['settleCcy'].toString()
        : quote;
    return Instrument(
      instId: (j['instId'] ?? '').toString(),
      type: type,
      base: base,
      quote: quote,
      settle: settle,
      tickSz: (j['tickSz'] ?? '0.01').toString(),
      lotSz: (j['lotSz'] ?? '0.0001').toString(),
      minSz: (j['minSz'] ?? '0').toString(),
      ctVal: (j['ctVal'] ?? '1').toString(),
      ctMult: (j['ctMult'] ?? '1').toString(),
      ctValCcy: (j['ctValCcy'] ?? '').toString(),
      state: (j['state'] ?? 'live').toString(),
    );
  }

  String get pair => '$base/$quote';

  String get displayName => type == InstType.swap ? '$base/$quote 永续' : pair;

  bool get isLive => state == 'live' || state == 'preopen';

  int get priceDecimals => Fmt.decimalsOfStep(tickSz);

  int get sizeDecimals => Fmt.decimalsOfStep(lotSz);

  double get contractValue => _d(ctVal) * (_d(ctMult) == 0 ? 1 : _d(ctMult));

  double get minSize => _d(minSz);
}

class Ticker {
  const Ticker({
    required this.instId,
    required this.last,
    required this.open24h,
    required this.high24h,
    required this.low24h,
    required this.vol24h,
    required this.volCcy24h,
    required this.ts,
    required this.type,
  });

  final String instId;
  final double last;
  final double open24h;
  final double high24h;
  final double low24h;
  final double vol24h;
  final double volCcy24h;
  final int ts;
  final InstType type;

  factory Ticker.fromJson(Map<String, dynamic> j, InstType type) {
    return Ticker(
      instId: (j['instId'] ?? '').toString(),
      last: _d(j['last']),
      open24h: _d(j['open24h']),
      high24h: _d(j['high24h']),
      low24h: _d(j['low24h']),
      vol24h: _d(j['vol24h']),
      volCcy24h: _d(j['volCcy24h']),
      ts: _i(j['ts']),
      type: type,
    );
  }

  double get changePct => open24h > 0 ? (last - open24h) / open24h * 100 : 0;

  double get changeAbs => last - open24h;

  double get quoteVolume => volCcy24h > 0 ? volCcy24h : vol24h * last;
}

class Candle {
  const Candle({
    required this.ts,
    required this.open,
    required this.high,
    required this.low,
    required this.close,
    required this.volume,
  });

  final int ts;
  final double open;
  final double high;
  final double low;
  final double close;
  final double volume;

  bool get up => close >= open;

  factory Candle.fromArray(List<dynamic> a) {
    return Candle(
      ts: _i(a.isNotEmpty ? a[0] : 0),
      open: _d(a.length > 1 ? a[1] : 0),
      high: _d(a.length > 2 ? a[2] : 0),
      low: _d(a.length > 3 ? a[3] : 0),
      close: _d(a.length > 4 ? a[4] : 0),
      volume: _d(a.length > 5 ? a[5] : 0),
    );
  }
}

class BookLevel {
  const BookLevel({required this.price, required this.size});

  final double price;
  final double size;
}

class OrderBook {
  const OrderBook({required this.asks, required this.bids, required this.ts});

  final List<BookLevel> asks;
  final List<BookLevel> bids;
  final int ts;

  static List<BookLevel> _levels(dynamic raw) {
    if (raw is! List) return const [];
    return raw
        .whereType<List>()
        .map((e) => BookLevel(
              price: _d(e.isNotEmpty ? e[0] : 0),
              size: _d(e.length > 1 ? e[1] : 0),
            ))
        .toList();
  }

  factory OrderBook.fromJson(Map<String, dynamic> j) {
    return OrderBook(
      asks: _levels(j['asks']),
      bids: _levels(j['bids']),
      ts: _i(j['ts']),
    );
  }

  double get bestAsk => asks.isNotEmpty ? asks.first.price : 0;
  double get bestBid => bids.isNotEmpty ? bids.first.price : 0;
  double get spread {
    if (bestAsk == 0 || bestBid == 0) return 0;
    return bestAsk - bestBid;
  }
}

class AccountSnapshot {
  const AccountSnapshot({
    required this.totalEq,
    required this.details,
    required this.uTime,
    required this.availEq,
  });

  final double totalEq;
  final List<BalanceEntry> details;
  final int uTime;
  final double availEq;

  static AccountSnapshot empty() =>
      const AccountSnapshot(totalEq: 0, details: [], uTime: 0, availEq: 0);

  double get spotValue => details.fold(0.0, (s, e) => s + e.eqUsd);

  factory AccountSnapshot.fromJson(Map<String, dynamic> j) {
    final rawDetails = j['details'];
    final details = <BalanceEntry>[];
    if (rawDetails is List) {
      for (final e in rawDetails) {
        if (e is Map<String, dynamic>) details.add(BalanceEntry.fromJson(e));
      }
    }
    details.sort((a, b) => b.eqUsd.compareTo(a.eqUsd));
    return AccountSnapshot(
      totalEq: _d(j['totalEq']),
      details: details,
      uTime: _i(j['uTime']),
      availEq: _d(j['availEq']),
    );
  }
}

class BalanceEntry {
  const BalanceEntry({
    required this.ccy,
    required this.eq,
    required this.cashBal,
    required this.avail,
    required this.frozen,
    required this.eqUsd,
    required this.upl,
    this.liab = 0,
  });

  final String ccy;
  final double eq;
  final double cashBal;
  final double avail;
  final double frozen;
  final double eqUsd;
  final double upl;

  /// Borrowed amount for spot margin; > 0 means this currency carries debt.
  final double liab;

  double get value => eqUsd > 0 ? eqUsd : eq;

  factory BalanceEntry.fromJson(Map<String, dynamic> j) {
    return BalanceEntry(
      ccy: (j['ccy'] ?? '').toString(),
      eq: _d(j['eq']),
      cashBal: _d(j['cashBal']),
      avail: _d(j['availBal']).abs() > 0 ? _d(j['availBal']) : _d(j['availEq']),
      frozen: _d(j['frozenBal']),
      eqUsd: _d(j['eqUsd']),
      upl: _d(j['upl']),
      liab: _d(j['liab']),
    );
  }
}

class Position {
  const Position({
    required this.instId,
    required this.instType,
    required this.posSide,
    required this.pos,
    required this.avgPx,
    required this.upl,
    required this.uplRatio,
    required this.lever,
    required this.margin,
    required this.mgnMode,
    required this.liqPx,
  });

  final String instId;
  final String instType;
  final String posSide;
  final double pos;
  final double avgPx;
  final double upl;
  final double uplRatio;
  final double lever;
  final double margin;
  final String mgnMode;
  final double liqPx;

  double get absPos => pos.abs();

  factory Position.fromJson(Map<String, dynamic> j) {
    return Position(
      instId: (j['instId'] ?? '').toString(),
      instType: (j['instType'] ?? '').toString(),
      posSide: (j['posSide'] ?? 'net').toString(),
      pos: _d(j['pos']),
      avgPx: _d(j['avgPx']),
      upl: _d(j['upl']),
      uplRatio: _d(j['uplRatio']),
      lever: _d(j['lever']),
      margin: _marginOf(j),
      mgnMode: (j['mgnMode'] ?? '').toString(),
      liqPx: _d(j['liqPx']),
    );
  }

  /// OKX leaves `margin` empty on cross positions; the initial margin it
  /// actually holds lives in `imr`. Fall back to notional / leverage when
  /// both are missing so the card never reads a hard zero.
  static double _marginOf(Map<String, dynamic> j) {
    final margin = _d(j['margin']);
    if (margin > 0) return margin;
    final imr = _d(j['imr']);
    if (imr > 0) return imr;
    final notional = _d(j['notionalUsd']);
    final lever = _d(j['lever']);
    if (notional > 0 && lever > 0) return notional / lever;
    return 0;
  }
}

class OrderRec {
  const OrderRec({
    required this.ordId,
    required this.instId,
    required this.instType,
    required this.side,
    required this.ordType,
    required this.px,
    required this.sz,
    required this.accFillSz,
    required this.avgPx,
    required this.state,
    required this.cTime,
    required this.tdMode,
    required this.posSide,
    required this.fee,
    required this.feeCcy,
  });

  final String ordId;
  final String instId;
  final String instType;
  final String side;
  final String ordType;
  final double px;
  final double sz;
  final double accFillSz;
  final double avgPx;
  final String state;
  final int cTime;
  final String tdMode;
  final String posSide;
  final double fee;
  final String feeCcy;

  double get filledPct => sz > 0 ? accFillSz / sz : 0;

  factory OrderRec.fromJson(Map<String, dynamic> j) {
    return OrderRec(
      ordId: (j['ordId'] ?? '').toString(),
      instId: (j['instId'] ?? '').toString(),
      instType: (j['instType'] ?? '').toString(),
      side: (j['side'] ?? '').toString(),
      ordType: (j['ordType'] ?? '').toString(),
      px: _d(j['px']),
      sz: _d(j['sz']),
      accFillSz: _d(j['accFillSz']),
      avgPx: _d(j['avgPx']),
      state: (j['state'] ?? '').toString(),
      cTime: _i(j['cTime']),
      tdMode: (j['tdMode'] ?? '').toString(),
      posSide: (j['posSide'] ?? '').toString(),
      fee: _d(j['fee']),
      feeCcy: (j['feeCcy'] ?? '').toString(),
    );
  }

  String get stateLabel => switch (state) {
        'live' => '挂单中',
        'partially_filled' => '部分成交',
        'filled' => '已成交',
        'canceled' => '已撤销',
        'failed' => '失败',
        _ => state,
      };
}

class Fill {
  const Fill({
    required this.instId,
    required this.side,
    required this.fillPx,
    required this.fillSz,
    required this.ts,
    required this.fee,
    required this.feeCcy,
    required this.ordType,
  });

  final String instId;
  final String side;
  final double fillPx;
  final double fillSz;
  final int ts;
  final double fee;
  final String feeCcy;
  final String ordType;

  double get notional => fillPx * fillSz;

  factory Fill.fromJson(Map<String, dynamic> j) {
    return Fill(
      instId: (j['instId'] ?? '').toString(),
      side: (j['side'] ?? '').toString(),
      fillPx: _d(j['fillPx']),
      fillSz: _d(j['fillSz']),
      ts: _i(j['ts']),
      fee: _d(j['fee']),
      feeCcy: (j['feeCcy'] ?? '').toString(),
      ordType: (j['ordType'] ?? '').toString(),
    );
  }
}
