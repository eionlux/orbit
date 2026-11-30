import 'dart:async';

import 'package:flutter/material.dart';

import 'data/account_store.dart';
import 'data/market_store.dart';
import 'data/models.dart';
import 'data/okx_client.dart';
import 'data/settings_store.dart';

class OrbitState extends ChangeNotifier with WidgetsBindingObserver {
  OrbitState() {
    settings = SettingsStore(api);
    market = MarketStore(api);
    account = AccountStore(api, market, settings);
    WidgetsBinding.instance.addObserver(this);
  }

  final OkxClient api = OkxClient();
  late final SettingsStore settings;
  late final MarketStore market;
  late final AccountStore account;

  int tab = 0;
  String tradeInstId = 'BTC-USDT';
  InstType tradeType = InstType.spot;
  String tradeSide = 'buy';
  bool tradeMargin = false;

  bool booted = false;
  String? bootError;
  bool _started = false;

  Future<void> init() async {
    if (_started) return;
    _started = true;
    try {
      await settings.load();
    } catch (e) {
      bootError = e.toString();
    }
    if (settings.hasCredentials) {
      unawaited(account.refresh());
    }
    booted = true;
    notifyListeners();
    // 行情初始化不再阻塞启动：首页 / 行情页都有自己的骨架屏与错误态，
    // 网络被墙时也能立即进入主界面，而不是永久停在启动页。
    unawaited(market.init());
  }

  void setTab(int index) {
    if (index == tab) {
      if (index != 2) account.refresh(silent: true);
      return;
    }
    tab = index;
    notifyListeners();
    if (index != 2) account.refresh(silent: true);
  }

  void openTrade({
    required String instId,
    required InstType type,
    String side = 'buy',
    bool margin = false,
  }) {
    tradeInstId = instId;
    tradeType = type;
    tradeSide = side;
    tradeMargin = margin;
    tab = 3;
    notifyListeners();
    account.refresh(silent: true);
  }

  void setTradeType(InstType type) {
    if (tradeType == type) return;
    tradeType = type;
    notifyListeners();
  }

  void setTradePair(String instId, InstType type) {
    tradeInstId = instId;
    tradeType = type;
    notifyListeners();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final active = state == AppLifecycleState.resumed;
    market.setActive(active);
    account.setActive(active);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    market.dispose();
    account.dispose();
    api.dispose();
    super.dispose();
  }
}

class OrbitScope extends InheritedNotifier<OrbitState> {
  const OrbitScope({
    super.key,
    required OrbitState state,
    required super.child,
  }) : super(notifier: state);

  static OrbitState of(BuildContext context) {
    final scope = context.dependOnInheritedWidgetOfExactType<OrbitScope>();
    assert(scope != null, 'OrbitScope not found');
    return scope!.notifier!;
  }
}
