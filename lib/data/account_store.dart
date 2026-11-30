import 'dart:async';

import 'package:flutter/foundation.dart';

import 'api_vault.dart';
import 'market_store.dart';
import 'models.dart';
import 'okx_client.dart';
import 'settings_store.dart';

class AccountStore extends ChangeNotifier {
  AccountStore(this.api, this.market, this.settings) {
    _lastSig = _signature();
    settings.addListener(_onSettings);
    _timer = Timer.periodic(const Duration(seconds: 12), (_) {
      if (_active && settings.hasCredentials) refresh(silent: true);
    });
  }

  final OkxClient api;
  final MarketStore market;
  final SettingsStore settings;

  AccountSnapshot? snapshot;
  List<Position> positions = const [];
  List<OrderRec> orders = const [];
  List<Fill> fills = const [];

  String posMode = 'net_mode';
  String acctLv = '';
  String uid = '';

  bool loading = false;
  String? error;
  int lastUpdate = 0;

  bool _refreshing = false;
  bool _active = true;
  String _lastSig = '';
  Timer? _timer;

  bool get hasData => snapshot != null;

  double get totalEquity => snapshot?.totalEq ?? 0;

  double get availableMargin {
    final a = snapshot?.availEq ?? 0;
    if (a > 0) return a;
    return availableOf('USDT');
  }

  double availableOf(String ccy) {
    final list = snapshot?.details ?? const <BalanceEntry>[];
    for (final e in list) {
      if (e.ccy.toUpperCase() == ccy.toUpperCase()) return e.avail;
    }
    return 0;
  }

  BalanceEntry? entryOf(String ccy) {
    final list = snapshot?.details ?? const <BalanceEntry>[];
    for (final e in list) {
      if (e.ccy.toUpperCase() == ccy.toUpperCase()) return e;
    }
    return null;
  }

  bool get isLongShortMode => posMode == 'long_short_mode';

  String get posModeLabel => isLongShortMode ? '双向持仓' : '单向持仓';

  String get acctLvLabel => switch (acctLv) {
        '1' => '现货模式',
        '2' => '合约模式（单币种保证金）',
        '3' => '多币种保证金模式',
        '4' => '组合保证金模式',
        _ => '账户等级 $acctLv',
      };

  /// Spot margin (MARGIN) is blocked in Futures mode (acctLv=2); Spot mode,
  /// multi-currency margin and portfolio margin all allow it via cross.
  bool get spotMarginSupported => acctLv != '2';

  /// Estimated 24h spot-portfolio PnL, derived from OKX open24h prices.
  double get pnl24h {
    var pnl = 0.0;
    for (final e in snapshot?.details ?? const <BalanceEntry>[]) {
      final ccy = e.ccy.toUpperCase();
      if (ccy == 'USDT' || ccy == 'USDC' || ccy == 'USD' || e.eq <= 0) continue;
      final t = market.tickerFor('$ccy-USDT');
      if (t == null || t.open24h <= 0) continue;
      pnl += e.eq * (t.last - t.open24h);
    }
    return pnl;
  }

  double get pnlPct24h {
    final base = totalEquity - pnl24h;
    if (base <= 0) return 0;
    return pnl24h / base * 100;
  }

  double changePctOf(String ccy) {
    if (ccy.toUpperCase() == 'USDT' || ccy.toUpperCase() == 'USDC') return 0;
    final t = market.tickerFor('${ccy.toUpperCase()}-USDT');
    return t?.changePct ?? 0;
  }

  Future<void> refresh({bool silent = false}) async {
    if (!settings.hasCredentials) {
      _clearState();
      return;
    }
    if (_refreshing) return;
    _refreshing = true;
    if (snapshot == null) {
      loading = true;
      notifyListeners();
    }

    try {
      final bal = await api.balance();
      snapshot = bal;

      try {
        positions = await api.positions();
      } catch (e) {
        positions = const [];
        debugPrint('positions: $e');
      }
      try {
        orders = await api.pendingOrders();
        orders = [...orders]..sort((a, b) => b.cTime.compareTo(a.cTime));
      } catch (e) {
        orders = const [];
        debugPrint('orders: $e');
      }
      try {
        fills = await api.fills();
        fills = [...fills]..sort((a, b) => b.ts.compareTo(a.ts));
      } catch (e) {
        fills = const [];
        debugPrint('fills: $e');
      }
      try {
        final cfg = await api.accountConfig();
        posMode = (cfg['posMode'] ?? 'net_mode').toString();
        acctLv = (cfg['acctLv'] ?? '').toString();
        uid = (cfg['uid'] ?? '').toString();
      } catch (e) {
        debugPrint('config: $e');
      }

      error = null;
      lastUpdate = DateTime.now().millisecondsSinceEpoch;
    } on OkxException catch (e) {
      error = e.message;
      if (!silent) debugPrint('account refresh: ${e.message}');
    } catch (e) {
      error = describeOkxError(e, prefix: '账户刷新失败');
    } finally {
      loading = false;
      _refreshing = false;
      notifyListeners();
    }
  }

  /// Tests the already-saved (encrypted) credentials without exposing them.
  Future<String> testSavedCredentials() async {
    final client = OkxClient()
      ..baseUrl = settings.host
      ..simulated = settings.simulated
      ..configureProxy(settings.effectiveProxy)
      ..credentialProvider = settings.hasCredentials
          ? ApiVault.instance.readCredentials
          : null;
    try {
      return await _describeConfig(client);
    } finally {
      client.dispose();
    }
  }

  Future<String> testCredentials(ApiCredentials cred) async {
    final client = OkxClient()
      ..baseUrl = settings.host
      ..simulated = settings.simulated
      ..configureProxy(settings.effectiveProxy)
      ..credentials = cred;
    try {
      return await _describeConfig(client);
    } finally {
      client.dispose();
    }
  }

  Future<String> _describeConfig(OkxClient client) async {
    final cfg = await client.accountConfig();
    final lv = (cfg['acctLv'] ?? '').toString();
    final mode = (cfg['posMode'] ?? 'net_mode').toString();
    final lvText = switch (lv) {
      '1' => '现货模式',
      '2' => '合约模式（单币种保证金）',
      '3' => '多币种保证金',
      '4' => '组合保证金',
      _ => 'Lv.$lv',
    };
    return '连接成功 · $lvText · ${mode == 'long_short_mode' ? '双向持仓' : '单向持仓'}';
  }

  Future<String> placeOrder({
    required String instId,
    required String tdMode,
    required String side,
    required String ordType,
    required String sz,
    String? px,
    String? posSide,
    String? tgtCcy,
    String? ccy,
    bool? reduceOnly,
  }) async {
    final id = await api.placeOrder(
      instId: instId,
      tdMode: tdMode,
      side: side,
      ordType: ordType,
      sz: sz,
      px: px,
      posSide: posSide,
      tgtCcy: tgtCcy,
      ccy: ccy,
      reduceOnly: reduceOnly,
    );
    _delayedRefresh();
    return id;
  }

  Future<void> cancelOrder(OrderRec order) async {
    await api.cancelOrder(order.instId, order.ordId);
    _delayedRefresh();
  }

  Future<void> setLeverage(String instId, int lever) async {
    if (isLongShortMode) {
      await api.setLeverage(instId: instId, lever: lever, posSide: 'long');
      await api.setLeverage(instId: instId, lever: lever, posSide: 'short');
    } else {
      await api.setLeverage(instId: instId, lever: lever);
    }
  }

  /// Spot margin leverage. OKX requires `instId` or `ccy` on set-leverage;
  /// cross MARGIN leverage is keyed by the margin currency, so pass both.
  Future<void> setMarginLeverage(String instId, int lever, String mgnMode) async {
    final parts = instId.split('-');
    final ccy = parts.length >= 2 ? parts[1] : null;
    await api.setLeverage(
      instId: instId,
      ccy: mgnMode == 'cross' ? ccy : null,
      lever: lever,
      mgnMode: mgnMode,
    );
    _delayedRefresh();
  }

  void _delayedRefresh() {
    Timer(const Duration(milliseconds: 800), () {
      if (settings.hasCredentials) refresh(silent: true);
    });
  }

  void setActive(bool active) {
    _active = active;
    if (active && settings.hasCredentials) refresh(silent: true);
  }

  String _signature() {
    return '${settings.credentialVersion}|${settings.maskedKey ?? ''}|${settings.host}|${settings.simulated}';
  }

  void _onSettings() {
    final sig = _signature();
    if (sig == _lastSig) return;
    _lastSig = sig;
    if (settings.hasCredentials) {
      refresh();
    } else {
      _clearState();
    }
  }

  void _clearState() {
    snapshot = null;
    positions = const [];
    orders = const [];
    fills = const [];
    error = null;
    lastUpdate = 0;
    loading = false;
    notifyListeners();
  }

  String get updatedLabel {
    if (lastUpdate == 0) return '--';
    final diff = DateTime.now().difference(
      DateTime.fromMillisecondsSinceEpoch(lastUpdate),
    );
    if (diff.inSeconds < 10) return '刚刚同步';
    return '${diff.inSeconds} 秒前';
  }

  @override
  void dispose() {
    _timer?.cancel();
    settings.removeListener(_onSettings);
    super.dispose();
  }
}
