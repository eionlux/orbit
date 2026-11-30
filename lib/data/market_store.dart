import 'dart:async';

import 'package:flutter/foundation.dart';

import '../core/format.dart';
import 'models.dart';
import 'okx_client.dart';

class MarketStore extends ChangeNotifier {
  MarketStore(this.api);

  final OkxClient api;

  final Map<String, Instrument> _instruments = {};
  final Map<String, Ticker> _spot = {};
  final Map<String, Ticker> _swap = {};
  final Map<String, List<Candle>> _sparks = {};
  final Map<String, List<Instrument>> _lists = {};

  bool loading = true;
  String? error;
  int lastUpdate = 0;

  Timer? _timer;
  bool _refreshing = false;
  bool _active = true;
  bool _initialized = false;

  static const majors = <String>[
    'BTC-USDT',
    'ETH-USDT',
    'SOL-USDT',
    'BNB-USDT',
    'XRP-USDT',
    'DOGE-USDT',
  ];

  bool get ready => _instruments.isNotEmpty && (_spot.isNotEmpty || _swap.isNotEmpty);

  Future<void> init() async {
    if (_initialized) {
      await refreshTickers(silent: false);
      return;
    }
    loading = true;
    error = null;
    notifyListeners();

    try {
      final results = await Future.wait<dynamic>([
        api.instruments(InstType.spot),
        api.instruments(InstType.swap),
        api.tickers(InstType.spot),
        api.tickers(InstType.swap),
      ]);

      final spotInstruments = results[0] as List<Instrument>;
      final swapInstruments = results[1] as List<Instrument>;
      final spotTickers = results[2] as List<Ticker>;
      final swapTickers = results[3] as List<Ticker>;

      _instruments.clear();
      for (final i in [...spotInstruments, ...swapInstruments]) {
        _instruments[i.instId] = i;
      }
      _replaceTickers(_spot, spotTickers);
      _replaceTickers(_swap, swapTickers);

      _initialized = true;
      lastUpdate = DateTime.now().millisecondsSinceEpoch;
      error = null;
      _lists.clear();
      loading = false;
      notifyListeners();

      _startTimer();
      unawaited(_loadSparks());
    } catch (e) {
      loading = false;
      error = describeOkxError(e, prefix: '行情加载失败');
      notifyListeners();
    }
  }

  void _replaceTickers(Map<String, Ticker> target, List<Ticker> source) {
    target.clear();
    for (final t in source) {
      target[t.instId] = t;
    }
  }

  void _startTimer() {
    _timer?.cancel();
    if (!_active) return;
    _timer = Timer.periodic(const Duration(seconds: 5), (_) {
      refreshTickers();
    });
  }

  Future<void> refreshTickers({bool silent = true}) async {
    if (_refreshing || !_active) return;
    _refreshing = true;
    try {
      final results = await Future.wait<dynamic>([
        api.tickers(InstType.spot),
        api.tickers(InstType.swap),
      ]);
      _replaceTickers(_spot, results[0] as List<Ticker>);
      _replaceTickers(_swap, results[1] as List<Ticker>);
      _lists.clear();
      lastUpdate = DateTime.now().millisecondsSinceEpoch;
      error = null;
    } catch (e) {
      if (!silent) {
        error = describeOkxError(e, prefix: '行情刷新失败');
      }
    } finally {
      _refreshing = false;
      notifyListeners();
    }
  }

  Future<void> _loadSparks() async {
    for (final instId in majors) {
      if (_sparks.containsKey(instId)) continue;
      try {
        final candles = await api.candles(instId, bar: '1H', limit: 24);
        if (candles.isNotEmpty) {
          _sparks[instId] = candles;
          notifyListeners();
        }
      } catch (_) {
        // Sparklines are decorative; ignore failures.
      }
    }
  }

  List<Candle>? spark(String instId) => _sparks[instId];

  Ticker? tickerFor(String instId) => _spot[instId] ?? _swap[instId];

  Ticker? tickerOf(InstType type, String instId) =>
      type == InstType.spot ? _spot[instId] : _swap[instId];

  Instrument? instrument(String instId) => _instruments[instId];

  double priceOf(String instId) => tickerFor(instId)?.last ?? 0;

  int get totalPairs => _instruments.length;

  List<String> quotesOf(InstType type) {
    final set = <String>{};
    for (final i in _instruments.values) {
      if (i.type != type) continue;
      final q = type == InstType.spot ? i.quote : i.settle;
      if (q.isNotEmpty) set.add(q);
    }
    final list = set.toList()..sort();
    final priority = ['USDT', 'USDC', 'USD', 'BTC', 'ETH'];
    list.sort((a, b) {
      final ai = priority.indexOf(a);
      final bi = priority.indexOf(b);
      if (ai >= 0 || bi >= 0) {
        if (ai < 0) return 1;
        if (bi < 0) return -1;
        return ai.compareTo(bi);
      }
      return a.compareTo(b);
    });
    return list;
  }

  /// All tradable instruments of a type, sorted by 24h quote volume.
  List<Instrument> listFor(
    InstType type, {
    String? quote,
    String query = '',
  }) {
    final q = query.trim().toUpperCase();
    final key = '${type.name}:${quote ?? '*'}:$q';
    final cached = _lists[key];
    if (cached != null) return cached;

    final rows = _instruments.values.where((i) {
      if (i.type != type) return false;
      if (quote != null && quote.isNotEmpty) {
        final qq = type == InstType.spot ? i.quote : i.settle;
        if (qq != quote) return false;
      }
      if (q.isEmpty) return true;
      return i.instId.toUpperCase().contains(q) ||
          i.base.toUpperCase().contains(q);
    }).toList();

    rows.sort((a, b) {
      final va = tickerOf(type, a.instId)?.quoteVolume ?? 0;
      final vb = tickerOf(type, b.instId)?.quoteVolume ?? 0;
      return vb.compareTo(va);
    });

    if (_lists.length > 40) _lists.clear();
    _lists[key] = rows;
    return rows;
  }

  List<Instrument> majorsOf(InstType type) {
    final ids = type == InstType.spot
        ? majors
        : majors.map((e) => e.replaceFirst('-USDT', '-USDT-SWAP')).toList();
    final list = <Instrument>[];
    for (final id in ids) {
      final i = _instruments[id];
      if (i != null) list.add(i);
    }
    return list;
  }

  void setActive(bool active) {
    _active = active;
    if (active) {
      refreshTickers();
      _startTimer();
    } else {
      _timer?.cancel();
      _timer = null;
    }
  }

  String get updatedLabel => lastUpdate == 0 ? '--' : Fmt.clock(lastUpdate);

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }
}
