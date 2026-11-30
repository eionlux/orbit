import 'dart:async';

import 'package:flutter/material.dart';

import '../../app_state.dart';
import '../../core/format.dart';
import '../../core/glass.dart';
import '../../core/theme.dart';
import '../../data/models.dart';
import '../../data/okx_client.dart';
import '../markets/candle_chart.dart';
import '../markets/market_detail_page.dart';
import '../settings/settings_page.dart';
import '../shell.dart';
import 'order_book.dart';

class TradePage extends StatefulWidget {
  const TradePage({super.key});

  @override
  State<TradePage> createState() => _TradePageState();
}

class _TradePageState extends State<TradePage> {
  OrbitState? _state;
  bool _started = false;

  String _instId = 'BTC-USDT';
  InstType _type = InstType.spot;
  String _side = 'buy';
  String _orderType = 'limit';
  bool _amountInQuote = true;
  int _leverage = 10;
  double _percent = 0;

  /// Spot margin (OKX MARGIN): borrow to trade the spot pair.
  bool _margin = false;
  String _mgnMode = 'cross';

  bool get _leveraged => _type == InstType.spot && _margin;

  final TextEditingController _priceCtrl = TextEditingController();
  final TextEditingController _amountCtrl = TextEditingController();

  List<Candle> _candles = const [];
  OrderBook? _book;
  bool _loadingChart = true;
  bool _submitting = false;
  Timer? _timer;
  int _ticks = 0;
  int _reqId = 0;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _state = OrbitScope.of(context);
    _instId = _state!.tradeInstId;
    _type = _state!.tradeType;
    _side = _state!.tradeSide;
    _margin = _state!.tradeMargin;
    _amountInQuote = _type == InstType.spot && _side == 'buy';
    _state!.addListener(_onState);
    _resetFields(notify: false);
    _loadPair();
    _timer = Timer.periodic(const Duration(milliseconds: 2600), (_) {
      if (!mounted || _state?.tab != 3) return;
      _ticks++;
      _loadPair(silent: _ticks % 2 != 0);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _state?.removeListener(_onState);
    _priceCtrl.dispose();
    _amountCtrl.dispose();
    super.dispose();
  }

  void _onState() {
    final s = _state;
    if (s == null) return;
    final pairChanged =
        s.tradeInstId != _instId || s.tradeType != _type;
    if (s.tradeMargin != _margin) {
      setState(() => _margin = s.tradeMargin);
    }
    if (pairChanged) {
      setState(() {
        _instId = s.tradeInstId;
        _type = s.tradeType;
        _side = s.tradeSide;
        _resetFields(notify: false);
      });
      _loadPair();
    } else if (s.tab == 3 && _candles.isEmpty) {
      _loadPair();
    }
  }

  void _resetFields({bool notify = true}) {
    _orderType = 'limit';
    _percent = 0;
    _amountInQuote = _type == InstType.spot && _side == 'buy';
    _amountCtrl.clear();
    _priceCtrl.clear();
    _candles = const [];
    _book = null;
    _loadingChart = true;
    final t = _state?.market.tickerOf(_type, _instId);
    final ins = _state?.market.instrument(_instId);
    if (t != null && t.last > 0) {
      _priceCtrl.text = _plainPrice(t.last, ins);
    }
    if (notify) setState(() {});
  }

  String _plainPrice(double value, Instrument? ins) {
    final d = ins?.priceDecimals ?? Fmt.decimalsForPrice(value);
    return value.toStringAsFixed(d);
  }

  double get _lastPrice {
    final t = _state?.market.tickerOf(_type, _instId);
    return t?.last ?? 0;
  }

  double get _effectivePrice {
    if (_orderType == 'market') return _lastPrice;
    return Fmt.parseNum(_priceCtrl.text);
  }

  double get _amount => Fmt.parseNum(_amountCtrl.text);

  double get _notional {
    final ins = _state?.market.instrument(_instId);
    final price = _effectivePrice;
    if (_type == InstType.swap) {
      if (ins == null) return 0;
      return _amount * ins.contractValue * price;
    }
    return _amountInQuote ? _amount : _amount * price;
  }

  Future<void> _loadPair({bool silent = false}) async {
    final api = _state?.api;
    if (api == null) return;
    final req = ++_reqId;
    final instId = _instId;
    if (!silent && _candles.isEmpty) {
      setState(() => _loadingChart = true);
    }
    try {
      final results = await Future.wait<dynamic>([
        api.candles(instId, bar: '15m', limit: 110),
        api.orderBook(instId, size: 20),
      ]);
      if (!mounted || req != _reqId) return;
      final candles = results[0] as List<Candle>;
      final book = results[1] as OrderBook;
      setState(() {
        _candles = candles;
        _book = book;
        _loadingChart = false;
      });
      if (_priceCtrl.text.isEmpty) {
        final t = _state?.market.tickerOf(_type, _instId);
        if (t != null && t.last > 0) {
          _priceCtrl.text = _plainPrice(
            t.last,
            _state?.market.instrument(_instId),
          );
        }
      }
    } catch (_) {
      if (!mounted || req != _reqId) return;
      setState(() => _loadingChart = false);
    }
  }

  void _applyPair(Instrument ins, {String? side}) {
    setState(() {
      _instId = ins.instId;
      _type = ins.type;
      if (side != null) _side = side;
      _resetFields(notify: false);
    });
    _state?.setTradePair(ins.instId, ins.type);
    _loadPair();
  }

  void _setType(int index) {
    final type = index == 0 ? InstType.spot : InstType.swap;
    if (type == _type) return;
    var candidate = _instId;
    if (type == InstType.swap && !candidate.endsWith('-SWAP')) {
      candidate = '$candidate-SWAP';
    } else if (type == InstType.spot && candidate.endsWith('-SWAP')) {
      candidate = candidate.replaceAll('-SWAP', '');
    }
    if (_state?.market.instrument(candidate) == null) {
      final list = _state?.market.listFor(type, quote: 'USDT') ?? const [];
      if (list.isNotEmpty) candidate = list.first.instId;
    }
    final ins = _state?.market.instrument(candidate);
    if (ins != null) {
      _applyPair(ins);
    } else {
      setState(() {
        _type = type;
        _instId = candidate;
        _resetFields(notify: false);
      });
      _state?.setTradePair(candidate, type);
    }
  }

  void _setSide(String side) {
    if (_side == side) return;
    setState(() {
      _side = side;
      _percent = 0;
      _amountCtrl.clear();
      _amountInQuote = _type == InstType.spot && side == 'buy';
    });
  }

  void _toggleUnit() {
    if (_type != InstType.spot) return;
    setState(() {
      _amountInQuote = !_amountInQuote;
      _amountCtrl.clear();
      _percent = 0;
    });
  }

  double get _available {
    final ins = _state?.market.instrument(_instId);
    if (ins == null) return 0;
    final account = _state!.account;
    if (_type == InstType.swap) return account.availableMargin;
    if (_leveraged) {
      // Approximate buying power incl. borrowing: margin equity × leverage.
      final budget = account.availableMargin * _leverage;
      if (_amountInQuote) return budget;
      return _effectivePrice <= 0 ? 0 : budget / _effectivePrice;
    }
    if (_side == 'buy' && _amountInQuote) {
      return account.availableOf(ins.quote);
    }
    if (_side == 'sell' && !_amountInQuote) {
      return account.availableOf(ins.base);
    }
    if (_side == 'buy') {
      return account.availableOf(ins.quote) / (_effectivePrice <= 0 ? 1 : _effectivePrice);
    }
    return account.availableOf(ins.base) * _effectivePrice;
  }

  void _applyPercent(double pct) {
    final ins = _state?.market.instrument(_instId);
    if (ins == null) return;
    final price = _effectivePrice;
    final account = _state!.account;
    setState(() => _percent = pct);

    if (_type == InstType.swap) {
      final cv = ins.contractValue;
      final maxContracts = price > 0 && cv > 0
          ? account.availableMargin * _leverage * pct / 100 / (price * cv)
          : 0.0;
      final v = Fmt.floorToStep(maxContracts, ins.lotSz);
      _amountCtrl.text = Fmt.qty(v, ins.lotSz);
      return;
    }

    double amount;
    if (_leveraged) {
      final budget = account.availableMargin * _leverage * pct / 100;
      amount = _amountInQuote
          ? budget
          : (price > 0 ? budget / price : 0);
    } else {
      final quoteBal = account.availableOf(ins.quote);
      final baseBal = account.availableOf(ins.base);
      if (_side == 'buy') {
        amount = _amountInQuote
            ? quoteBal * pct / 100
            : (price > 0 ? quoteBal * pct / 100 / price : 0);
      } else {
        amount = _amountInQuote
            ? baseBal * pct / 100 * price
            : baseBal * pct / 100;
      }
    }
    final decimals = _amountInQuote ? 2 : ins.sizeDecimals.clamp(2, 8).toInt();
    _amountCtrl.text = amount.toStringAsFixed(decimals);
  }

  Future<void> _changeLeverage(int value) async {
    final state = _state;
    if (state == null) return;
    setState(() => _leverage = value);
    if (!state.settings.hasCredentials) {
      OrbitToast.show(context, '绑定 API 密钥后可同步杠杆', error: true);
      return;
    }
    try {
      if (_leveraged) {
        await state.account.setMarginLeverage(_instId, value, _mgnMode);
      } else {
        await state.account.setLeverage(_instId, value);
      }
      if (mounted) OrbitToast.show(context, '已同步 ${value}x 杠杆到 OKX');
    } catch (e) {
      debugPrint('set-leverage rejected: $e');
      if (mounted) OrbitToast.show(context, describeOkxError(e, prefix: '设置杠杆失败'), error: true);
    }
  }

  void _setMgnMode(String mode) {
    if (_mgnMode == mode) return;
    setState(() => _mgnMode = mode);
    if (_state?.settings.hasCredentials ?? false) {
      _changeLeverage(_leverage);
    }
  }

  _TicketOrder? _buildOrder() {
    final ins = _state?.market.instrument(_instId);
    if (ins == null) {
      OrbitToast.show(context, '交易对尚未就绪', error: true);
      return null;
    }
    final price = _effectivePrice;
    if (price <= 0) {
      OrbitToast.show(context, '请输入有效价格', error: true);
      return null;
    }
    final amount = _amount;
    if (amount <= 0) {
      OrbitToast.show(context, '请输入下单数量', error: true);
      return null;
    }

    if (_type == InstType.swap) {
      final contracts = Fmt.floorToStep(amount, ins.lotSz);
      if (contracts < ins.minSize || contracts <= 0) {
        OrbitToast.show(context, '最小下单量为 ${ins.minSz} 张', error: true);
        return null;
      }
      final sz = Fmt.qty(contracts, ins.lotSz);
      final posSide = _state!.account.isLongShortMode
          ? (_side == 'buy' ? 'long' : 'short')
          : null;
      final notional = contracts * ins.contractValue * price;
      return _TicketOrder(
        instId: _instId,
        tdMode: 'cross',
        side: _side,
        ordType: _orderType,
        sz: sz,
        px: _orderType == 'limit' ? Fmt.roundToStep(price, ins.tickSz).toStringAsFixed(ins.priceDecimals) : null,
        posSide: posSide,
        tgtCcy: null,
        priceLabel: _orderType == 'limit' ? Fmt.price(price, decimals: ins.priceDecimals) : '市价',
        sizeLabel: '$sz 张',
        notional: notional,
        margin: notional / _leverage,
        leverage: _leverage,
      );
    }

    // Spot: limit orders always size in base; market may size in quote.
    final isQuoteOrder = _amountInQuote;
    final baseQty = isQuoteOrder ? amount / price : amount;
    final tdMode = _leveraged ? _mgnMode : 'cash';
    final lever = _leveraged ? _leverage : 1;

    // tgtCcy=quote_ccy is only valid for cash spot orders. OKX rejects the
    // whole request (`All operations failed`) when a MARGIN order carries it,
    // so leveraged buys sized in USDT are converted to a base-currency size.
    if (!_leveraged && _orderType == 'market' && _side == 'buy' && isQuoteOrder) {
      if (amount < ins.minSize * price) {
        OrbitToast.show(context, '下单金额低于最小限制', error: true);
        return null;
      }
      return _TicketOrder(
        instId: _instId,
        tdMode: tdMode,
        side: _side,
        ordType: 'market',
        sz: Fmt.amount(amount, maxDecimals: 6),
        px: null,
        posSide: null,
        tgtCcy: 'quote_ccy',
        priceLabel: '市价',
        sizeLabel: '${Fmt.price(amount, decimals: 2)} ${ins.quote}',
        notional: amount,
        margin: amount / lever,
        leverage: lever,
      );
    }

    final rounded = Fmt.floorToStep(baseQty, ins.lotSz);
    if (rounded < ins.minSize || rounded <= 0) {
      OrbitToast.show(context, '最小下单量为 ${ins.minSz} ${ins.base}', error: true);
      return null;
    }
    final sz = rounded.toStringAsFixed(ins.sizeDecimals.clamp(0, 8).toInt());
    final tgtCcy = (_orderType == 'market' && !_leveraged) ? 'base_ccy' : null;

    if (_side == 'sell' && !_leveraged) {
      final available = _state!.account.availableOf(ins.base);
      if (rounded > available + 1e-9) {
        OrbitToast.show(context, '可用 ${ins.base} 不足', error: true);
        return null;
      }
    }

    return _TicketOrder(
      instId: _instId,
      tdMode: tdMode,
      side: _side,
      ordType: _orderType,
      sz: sz,
      px: _orderType == 'limit'
          ? Fmt.roundToStep(price, ins.tickSz).toStringAsFixed(ins.priceDecimals)
          : null,
      posSide: null,
      tgtCcy: tgtCcy,
      ccy: _leveraged && _mgnMode == 'cross' ? ins.quote : null,
      priceLabel: _orderType == 'limit' ? Fmt.price(price, decimals: ins.priceDecimals) : '市价',
      sizeLabel: isQuoteOrder && _leveraged
          ? '$sz ${ins.base}（由 ${Fmt.price(amount, decimals: 2)} ${ins.quote} 换算）'
          : '$sz ${ins.base}',
      notional: rounded * price,
      margin: rounded * price / lever,
      leverage: lever,
    );
  }

  Future<void> _openConfirm() async {
    final state = _state;
    if (state == null) return;
    if (!state.settings.hasCredentials) {
      OrbitToast.show(context, '请先绑定 OKX API 密钥', error: true);
      Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => const SettingsPage()),
      );
      return;
    }
    final order = _buildOrder();
    if (order == null) return;
    final ins = state.market.instrument(_instId);
    if (ins == null) return;

    final confirmed = await showOrbitSheet<bool>(
      context,
      maxHeight: 0.8,
      builder: (ctx) => Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.zero,
                  gradient: _side == 'buy' ? OrbitGrad.buy : OrbitGrad.sell,
                ),
                child: Icon(
                  _side == 'buy' ? Icons.arrow_upward_rounded : Icons.arrow_downward_rounded,
                  size: 18,
                  color: _side == 'buy' ? const Color(0xFF04141A) : Colors.white,
                ),
              ),
              const SizedBox(width: 10),
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '确认${_side == 'buy' ? '买入' : '卖出'}',
                    style: OrbitText.style(18, weight: FontWeight.w700),
                  ),
                  Text(
                    '${ins.base}/${ins.quote} · ${_type == InstType.swap ? '永续' : (_leveraged ? '现货杠杆' : '现货')}',
                    style: OrbitText.style(10, color: OrbitColors.mute),
                  ),
                ],
              ),
              const Spacer(),
              GlowBadge(
                label: _orderType == 'limit' ? '限价' : '市价',
                color: OrbitColors.aquaInk,
              ),
            ],
          ),
          const SizedBox(height: 16),
          KeyValueRow(label: '方向', value: _side == 'buy' ? '买入 / 做多' : '卖出 / 做空', valueColor: _side == 'buy' ? OrbitColors.greenInk : OrbitColors.redInk),
          KeyValueRow(label: '委托价格', value: order.priceLabel),
          KeyValueRow(label: '委托数量', value: order.sizeLabel),
          KeyValueRow(
            label: '名义价值',
            value: '\$${Fmt.price(order.notional, decimals: 2)}',
          ),
          KeyValueRow(
            label: '保证金模式',
            value: _type == InstType.swap
                ? '全仓 Cross · ${_leverage}x'
                : _leveraged
                    ? '${_mgnMode == 'cross' ? '全仓 Cross' : '逐仓 Isolated'} · ${_leverage}x'
                    : '现货全款',
          ),
          if (_type == InstType.swap || _leveraged)
            KeyValueRow(
              label: '预估保证金',
              value: '\$${Fmt.price(order.margin, decimals: 2)}',
            ),
          if (_leveraged)
            KeyValueRow(
              label: '借币',
              value: '由 OKX 按账户自动借币模式处理',
              valueColor: OrbitColors.amberInk,
            ),
          KeyValueRow(
            label: '预估手续费',
            value: '≈ \$${Fmt.price(order.notional * 0.001, decimals: 2)}',
          ),
          const SizedBox(height: 10),
          Text(
            '订单将使用你的 API 密钥在本机签名后直发 OKX。限价单可在「当前委托」中撤销；市价单提交后不可撤回。',
            style: OrbitText.style(9.5, color: OrbitColors.mute, height: 1.5),
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: GestureDetector(
                  onTap: () => Navigator.pop(ctx, false),
                  child: Container(
                    height: 46,
                    decoration: BoxDecoration(
                      color: OrbitColors.paperSoft,
                      border: Border.all(
                        color: OrbitColors.ink.withValues(alpha: 0.12),
                      ),
                    ),
                    child: Center(
                      child: Text(
                        '取消',
                        style: OrbitText.style(12.5, color: OrbitColors.dim),
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                flex: 2,
                child: GlassButton(
                  label: '确认${_side == 'buy' ? '买入' : '卖出'}',
                  gradient: _side == 'buy' ? OrbitGrad.buy : OrbitGrad.sell,
                  textColor: _side == 'buy' ? const Color(0xFF04141A) : Colors.white,
                  height: 46,
                  fontSize: 13,
                  onTap: () => Navigator.pop(ctx, true),
                ),
              ),
            ],
          ),
        ],
      ),
    );

    if (confirmed == true) {
      await _submit(order);
    }
  }

  Future<void> _submit(_TicketOrder order) async {
    final state = _state;
    if (state == null) return;
    setState(() => _submitting = true);
    try {
      final ordId = await state.account.placeOrder(
        instId: order.instId,
        tdMode: order.tdMode,
        side: order.side,
        ordType: order.ordType,
        sz: order.sz,
        px: order.px,
        posSide: order.posSide,
        tgtCcy: order.tgtCcy,
        ccy: order.ccy,
      );
      if (mounted) {
        OrbitToast.show(
          context,
          ordId.isEmpty
              ? '下单成功'
              : '下单成功 · ${ordId.substring(0, ordId.length > 12 ? 12 : ordId.length)}',
        );
        setState(() {
          _amountCtrl.clear();
          _percent = 0;
        });
      }
    } on OkxException catch (e) {
      debugPrint('order rejected: code=${e.code} msg=${e.message}');
      if (mounted) OrbitToast.show(context, e.message, error: true);
    } catch (e) {
      if (mounted) OrbitToast.show(context, describeOkxError(e, prefix: '下单失败'), error: true);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _cancel(OrderRec order) async {
    try {
      await _state!.account.cancelOrder(order);
      if (mounted) OrbitToast.show(context, '已提交撤单');
    } catch (e) {
      if (mounted) OrbitToast.show(context, describeOkxError(e, prefix: '撤单失败'), error: true);
    }
  }

  Future<void> _pickPair() async {
    final state = _state;
    if (state == null) return;
    final result = await showOrbitSheet<Instrument>(
      context,
      maxHeight: 0.86,
      builder: (ctx) => _PairPicker(state: state, initialType: _type),
    );
    if (result != null) {
      _applyPair(result);
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = OrbitScope.of(context);
    final market = state.market;
    final account = state.account;
    final ins = market.instrument(_instId);
    final ticker = market.tickerOf(_type, _instId);
    final base = ins?.base ?? _instId.split('-').first;
    final quote = ins?.quote ?? 'USDT';
    final decimals = ins?.priceDecimals ?? Fmt.decimalsForPrice(ticker?.last ?? 0);
    final change = ticker?.changePct ?? 0;
    final color = OrbitColors.change(change);
    final sideColor = _side == 'buy' ? OrbitColors.greenInk : OrbitColors.redInk;

    return AnimatedBuilder(
      animation: Listenable.merge([market, account, state.settings]),
      builder: (context, _) {
        final filteredOrders = account.orders
            .where((o) => o.instId == _instId)
            .take(4)
            .toList();

        return ListView(
          padding: const EdgeInsets.fromLTRB(8, 8, 8, orbitNavSpace),
          physics: const BouncingScrollPhysics(),
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('交易', style: OrbitText.title),
                    const SizedBox(height: 5),
                    Text(
                      '现货与永续 · API 本机签名',
                      style: OrbitText.style(9.5, color: OrbitColors.muteOnDark),
                    ),
                  ],
                ),
                const Spacer(),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Row(
                      children: [
                        StatusDot(
                          color: state.settings.hasCredentials
                              ? (account.error != null ? OrbitColors.redInk: OrbitColors.greenInk)
                              : OrbitColors.muteOnDark,
                          size: 5,
                        ),
                        const SizedBox(width: 5),
                        Text(
                          state.settings.hasCredentials
                              ? (state.settings.simulated ? '模拟盘已连接' : '实盘已连接')
                              : '未绑定 API',
                          style: OrbitText.style(9, color: OrbitColors.muteOnDark),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    GlassIconButton(
                      icon: Icons.tune_rounded,
                      size: 34,
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute(builder: (_) => const SettingsPage()),
                      ),
                    ),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 14),
            Row(
              children: [
                Expanded(
                  child: GlassSegmented(
                    labels: const ['现货', '永续合约'],
                    index: _type == InstType.spot ? 0 : 1,
                    onChanged: _setType,
                    height: 40,
                    activeColor: _type == InstType.swap ? OrbitColors.violetInk : OrbitColors.aquaInk,
                  ),
                ),
                const SizedBox(width: 10),
                GlassIconButton(
                  icon: Icons.search_rounded,
                  size: 40,
                  onTap: _pickPair,
                ),
              ],
            ),
            const SizedBox(height: 10),
            GlassPanel(
              padding: const EdgeInsets.fromLTRB(12, 10, 10, 10),
              radius: 20,
              onTap: _pickPair,
              child: Row(
                children: [
                  CoinAvatar(symbol: base, size: 36),
                  const SizedBox(width: 10),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Text(
                            '$base/$quote',
                            style: OrbitText.style(15, weight: FontWeight.w700),
                          ),
                          const SizedBox(width: 5),
                          GlowBadge(
                            label: _type == InstType.swap
                                ? '永续'
                                : (_leveraged ? '杠杆' : '现货'),
                            color: _type == InstType.swap
                                ? OrbitColors.violetInk
                                : (_leveraged ? OrbitColors.amberInk : OrbitColors.aquaInk),
                            fontSize: 8,
                          ),
                        ],
                      ),
                      const SizedBox(height: 2),
                      Text(
                        ins?.instId ?? _instId,
                        style: OrbitText.style(9, color: OrbitColors.mute),
                      ),
                    ],
                  ),
                  const Spacer(),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Text(
                        ticker == null ? '--' : Fmt.price(ticker.last, decimals: decimals),
                        style: OrbitText.style(14, weight: FontWeight.w700, tabular: true),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        ticker == null ? '--' : Fmt.pct(change),
                        style: OrbitText.style(
                          9.5,
                          weight: FontWeight.w600,
                          color: color,
                          tabular: true,
                        ),
                      ),
                    ],
                  ),
                  Icon(Icons.keyboard_arrow_down_rounded, size: 20, color: OrbitColors.dim),
                ],
              ),
            ),
            const SizedBox(height: 12),
            GlassPanel(
              padding: const EdgeInsets.fromLTRB(12, 10, 8, 8),
              radius: 20,
              child: Column(
                children: [
                  Row(
                    children: [
                      Text('走势', style: OrbitText.style(11.5, weight: FontWeight.w600)),
                      const SizedBox(width: 5),
                      Text('15m', style: OrbitText.style(9, color: OrbitColors.mute)),
                      const Spacer(),
                      GestureDetector(
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => MarketDetailPage(
                              instId: _instId,
                              type: _type,
                            ),
                          ),
                        ),
                        child: Row(
                          children: [
                            Text(
                              '完整行情',
                              style: OrbitText.style(9.5, color: OrbitColors.aquaInk),
                            ),
                            Icon(Icons.chevron_right_rounded, size: 13, color: OrbitColors.aquaInk),
                          ],
                        ),
                      ),
                    ],
                  ),
                  if (_candles.isEmpty)
                    SizedBox(
                      height: 142,
                      child: Center(
                        child: _loadingChart
                            ? const OrbitLoader(size: 22)
                            : Text(
                                'K线暂不可用',
                                style: OrbitText.style(10, color: OrbitColors.mute),
                              ),
                      ),
                    )
                  else
                    Padding(
                      padding: const EdgeInsets.only(right: 4),
                      child: CandleChart(
                        candles: _candles,
                        height: 146,
                        priceDecimals: decimals,
                        bar: '15m',
                        showVolume: false,
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            GlassPanel(
              padding: const EdgeInsets.fromLTRB(14, 10, 14, 8),
              radius: 20,
              child: Column(
                children: [
                  Row(
                    children: [
                      Text('盘口', style: OrbitText.style(11.5, weight: FontWeight.w600)),
                      const SizedBox(width: 5),
                      Text('点击价格填入', style: OrbitText.style(8.5, color: OrbitColors.mute)),
                      const Spacer(),
                      Text('实时', style: OrbitText.style(8.5, color: OrbitColors.greenInk)),
                      const SizedBox(width: 4),
                      const StatusDot(size: 4),
                    ],
                  ),
                  const SizedBox(height: 4),
                  OrderBookView(
                    book: _book,
                    priceDecimals: decimals,
                    rows: 5,
                    rowHeight: 17,
                    base: base,
                    quote: quote,
                    lastPrice: ticker?.last,
                    showHeader: false,
                    onPriceTap: (price) {
                      setState(() {
                        _orderType = 'limit';
                        _priceCtrl.text = price.toStringAsFixed(decimals);
                      });
                    },
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            GlassPanel(
              padding: const EdgeInsets.fromLTRB(14, 14, 14, 14),
              radius: 22,
              glowColor: sideColor,
              fillOpacity: 0.07,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Text(
                        '下单',
                        style: OrbitText.style(12, weight: FontWeight.w600),
                      ),
                      const SizedBox(width: 6),
                      Text(
                        '$base/$quote',
                        style: OrbitText.style(9.5, color: OrbitColors.mute),
                      ),
                      const Spacer(),
                      if (_type == InstType.swap)
                        GlowBadge(
                          label: '全仓 ${_leverage}x',
                          color: OrbitColors.violetInk,
                          fontSize: 8.5,
                        )
                      else if (_leveraged)
                        GlowBadge(
                          label: '${_mgnMode == 'cross' ? '全仓' : '逐仓'} ${_leverage}x',
                          color: OrbitColors.amberInk,
                          fontSize: 8.5,
                        )
                      else
                        GlowBadge(label: '现货', color: OrbitColors.aquaInk, fontSize: 8.5),
                    ],
                  ),
                  const SizedBox(height: 12),
                  _SideToggle(
                    side: _side,
                    onChanged: _setSide,
                  ),
                  const SizedBox(height: 10),
                  GlassSegmented(
                    labels: const ['限价', '市价'],
                    index: _orderType == 'limit' ? 0 : 1,
                    onChanged: (i) => setState(() {
                      _orderType = i == 0 ? 'limit' : 'market';
                      _percent = 0;
                    }),
                    height: 36,
                    fontSize: 12,
                    activeColor: sideColor,
                  ),
                  const SizedBox(height: 12),
                  if (_orderType == 'limit')
                    GlassField(
                      controller: _priceCtrl,
                      label: '委托价格',
                      hint: '输入价格',
                      suffix: quote,
                      keyboardType: const TextInputType.numberWithOptions(decimal: true),
                      onChanged: (_) => setState(() {}),
                    )
                  else
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '执行价格',
                          style: OrbitText.style(11, color: OrbitColors.dim, letterSpacing: 0.3),
                        ),
                        const SizedBox(height: 7),
                        Container(
                          height: 50,
                          padding: const EdgeInsets.symmetric(horizontal: 12),
                          decoration: BoxDecoration(
                            color: OrbitColors.paperSoft,
                            border: Border.all(
                              color: OrbitColors.ink.withValues(alpha: 0.10),
                            ),
                          ),
                          child: Row(
                            children: [
                              Text(
                                '以最优市场价格成交',
                                style: OrbitText.style(12, color: OrbitColors.mute),
                              ),
                              const Spacer(),
                              Text(
                                ticker == null ? '--' : '≈ ${Fmt.price(ticker.last, decimals: decimals)}',
                                style: OrbitText.style(11.5, color: OrbitColors.dim, tabular: true),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  const SizedBox(height: 10),
                  GlassField(
                    controller: _amountCtrl,
                    label: _type == InstType.swap ? '下单数量（张）' : '下单数量',
                    hint: _type == InstType.swap ? '输入合约张数' : '输入数量',
                    suffix: _type == InstType.swap ? '张' : (_amountInQuote ? quote : base),
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    onChanged: (_) => setState(() {}),
                    trailing: _type == InstType.spot
                        ? GestureDetector(
                            onTap: _toggleUnit,
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 4),
                              decoration: BoxDecoration(
                                borderRadius: BorderRadius.zero,
                                color: OrbitColors.aquaInk.withValues(alpha: 0.10),
                                border: Border.all(color: OrbitColors.aquaInk.withValues(alpha: 0.25)),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    _amountInQuote ? 'USDT' : base,
                                    style: OrbitText.style(9, weight: FontWeight.w600, color: OrbitColors.aquaInk),
                                  ),
                                  Icon(Icons.swap_horiz_rounded, size: 11, color: OrbitColors.aquaInk),
                                ],
                              ),
                            ),
                          )
                        : null,
                  ),
                  const SizedBox(height: 7),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          _type == InstType.swap
                              ? '保证金可用 ${Fmt.price(account.availableMargin, decimals: 2)} USDT'
                              : _leveraged
                                  ? '杠杆购买力 ≈ ${Fmt.price(account.availableMargin * _leverage, decimals: 2)} USDT（含借币）'
                                  : '可用 ${Fmt.amount(_available, maxDecimals: 4)} ${_amountInQuote ? quote : base}',
                          style: OrbitText.style(9, color: OrbitColors.mute, tabular: true),
                        ),
                      ),
                      Text(
                        '≈ \$${Fmt.price(_notional, decimals: 2)}',
                        style: OrbitText.style(9.5, color: OrbitColors.dim, tabular: true),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Row(
                    children: [
                      Expanded(
                        child: SliderTheme(
                          data: SliderThemeData(
                            trackHeight: 3,
                            activeTrackColor: sideColor,
                            inactiveTrackColor:
                                OrbitColors.ink.withValues(alpha: 0.12),
                            thumbColor: sideColor,
                            overlayColor: sideColor.withValues(alpha: 0.12),
                            thumbShape: const RoundSliderThumbShape(
                              enabledThumbRadius: 7,
                            ),
                            overlayShape: const RoundSliderOverlayShape(
                              overlayRadius: 15,
                            ),
                            showValueIndicator: ShowValueIndicator.never,
                          ),
                          child: Slider(
                            value: _percent.clamp(0, 100).toDouble(),
                            max: 100,
                            divisions: 100,
                            semanticFormatterCallback: (v) =>
                                '${v.round()}%',
                            onChanged: (v) => _applyPercent(v.roundToDouble()),
                          ),
                        ),
                      ),
                      SizedBox(
                        width: 46,
                        child: Text(
                          '${_percent.round()}%',
                          textAlign: TextAlign.right,
                          style: OrbitText.style(
                            11,
                            weight: FontWeight.w700,
                            color: _percent > 0 ? sideColor : OrbitColors.mute,
                            tabular: true,
                          ),
                        ),
                      ),
                    ],
                  ),
                  if (_type == InstType.spot) ...[
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Text(
                          '杠杆交易',
                          style: OrbitText.style(10.5, weight: FontWeight.w600),
                        ),
                        const SizedBox(width: 6),
                        Text(
                          _margin ? '借币买卖 · MARGIN' : '现货全款 · CASH',
                          style: OrbitText.style(8.5, color: OrbitColors.mute),
                        ),
                        const Spacer(),
                        GlassSwitch(
                          value: _margin,
                          activeColor: OrbitColors.amberInk,
                          onChanged: (v) {
                            if (v && !state.account.spotMarginSupported) {
                              OrbitToast.show(
                                context,
                                '当前账户是「${state.account.acctLvLabel}」，'
                                'OKX 已不允许该模式做现货杠杆。请到 OKX 网页/App → 资产 → 账户模式，'
                                '切换为「多币种保证金模式」或「组合保证金模式」后再开启',
                                error: true,
                              );
                              return;
                            }
                            setState(() {
                              _margin = v;
                              _percent = 0;
                              _amountCtrl.clear();
                              if (v && _leverage > 10) _leverage = 10;
                            });
                            _state?.tradeMargin = v;
                            if (v && (state.settings.hasCredentials)) {
                              _changeLeverage(_leverage);
                            }
                          },
                        ),
                      ],
                    ),
                  ],
                  if (_type == InstType.swap || _leveraged) ...[
                    const SizedBox(height: 10),
                    if (_leveraged) ...[
                      Row(
                        children: [
                          Text('保证金', style: OrbitText.style(10, color: OrbitColors.dim)),
                          const SizedBox(width: 8),
                          for (final mode in const ['cross', 'isolated'])
                            Padding(
                              padding: const EdgeInsets.only(right: 5),
                              child: GestureDetector(
                                onTap: () => _setMgnMode(mode),
                                child: Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.zero,
                                    color: _mgnMode == mode
                                        ? OrbitColors.amberInk.withValues(alpha: 0.13)
                                        : OrbitColors.line,
                                    border: Border.all(
                                      color: _mgnMode == mode
                                          ? OrbitColors.amberInk.withValues(alpha: 0.4)
                                          : OrbitColors.line,
                                    ),
                                  ),
                                  child: Text(
                                    mode == 'cross' ? '全仓' : '逐仓',
                                    style: OrbitText.style(
                                      9,
                                      weight: _mgnMode == mode ? FontWeight.w600 : FontWeight.w500,
                                      color: _mgnMode == mode ? OrbitColors.amberInk : OrbitColors.dim,
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          const Spacer(),
                          Text(
                            '借币由 OKX 自动处理',
                            style: OrbitText.style(8, color: OrbitColors.mute),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                    ],
                    Row(
                      children: [
                        Text('杠杆', style: OrbitText.style(10, color: OrbitColors.dim)),
                        const SizedBox(width: 8),
                        Expanded(
                          child: SizedBox(
                            height: 26,
                            child: ListView(
                              scrollDirection: Axis.horizontal,
                              children: [
                                for (final lv in (_leveraged
                                    ? const [1, 2, 3, 5, 10]
                                    : const [1, 3, 5, 10, 20, 50]))
                                  Padding(
                                    padding: const EdgeInsets.only(right: 5),
                                    child: GestureDetector(
                                      onTap: () => _changeLeverage(lv),
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 9),
                                        alignment: Alignment.center,
                                        decoration: BoxDecoration(
                                          borderRadius: BorderRadius.zero,
                                          color: _leverage == lv
                                              ? OrbitColors.violetInk.withValues(alpha: 0.14)
                                              : OrbitColors.line,
                                          border: Border.all(
                                            color: _leverage == lv
                                                ? OrbitColors.violetInk.withValues(alpha: 0.4)
                                                : OrbitColors.line,
                                          ),
                                        ),
                                        child: Text(
                                          '${lv}x',
                                          style: OrbitText.style(
                                            9,
                                            weight: _leverage == lv
                                                ? FontWeight.w600
                                                : FontWeight.w500,
                                            color: _leverage == lv
                                                ? OrbitColors.violetInk
                                                : OrbitColors.dim,
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        ),
                        Text('同步至 OKX', style: OrbitText.style(8, color: OrbitColors.mute)),
                      ],
                    ),
                  ],
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          _type == InstType.swap || _leveraged
                              ? '预估保证金 \$${Fmt.price(_notional / _leverage, decimals: 2)} · 手续费 0.10%'
                              : '预估手续费 ≈ \$${Fmt.price(_notional * 0.001, decimals: 2)}',
                          style: OrbitText.style(9, color: OrbitColors.mute),
                        ),
                      ),
                      if (!state.settings.hasCredentials)
                        GestureDetector(
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute(builder: (_) => const SettingsPage()),
                          ),
                          child: Text(
                            '绑定密钥',
                            style: OrbitText.style(9.5, color: OrbitColors.aquaInk, weight: FontWeight.w600),
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  GlassButton(
                    label: _submitting
                        ? '签名并提交…'
                        : _type == InstType.swap
                            ? (_side == 'buy' ? '开多 $base' : '开空 $base')
                            : _leveraged
                                ? '杠杆${_side == 'buy' ? '买入' : '卖出'} $base'
                                : '${_side == 'buy' ? '买入' : '卖出'} $base',
                    gradient: _side == 'buy' ? OrbitGrad.buyAccent : OrbitGrad.sellAccent,
                    textColor: (_side == 'buy' && OrbitColors.isNight)
                        ? const Color(0xFF04141A)
                        : Colors.white,
                    height: 50,
                    fontSize: 14,
                    icon: _side == 'buy' ? Icons.arrow_upward_rounded : Icons.arrow_downward_rounded,
                    enabled: !_submitting,
                    onTap: _openConfirm,
                  ),
                ],
              ),
            ),
            const SizedBox(height: 22),
            SectionHeader(
              title: '当前委托',
              trailing: Text(
                filteredOrders.isEmpty ? '仅显示当前交易对' : '${filteredOrders.length} 笔',
                style: OrbitText.style(9.5, color: OrbitColors.mute),
              ),
            ),
            GlassPanel(
              padding: const EdgeInsets.fromLTRB(14, 4, 10, 4),
              radius: 20,
              child: filteredOrders.isEmpty
                  ? Padding(
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(Icons.inbox_rounded, size: 14, color: OrbitColors.mute.withValues(alpha: 0.8)),
                          const SizedBox(width: 6),
                          Text(
                            '当前交易对暂无挂单',
                            style: OrbitText.style(10, color: OrbitColors.mute),
                          ),
                        ],
                      ),
                    )
                  : Column(
                      children: [
                        for (var i = 0; i < filteredOrders.length; i++) ...[
                          _PendingOrderRow(
                            order: filteredOrders[i],
                            onCancel: () => _cancel(filteredOrders[i]),
                          ),
                          if (i != filteredOrders.length - 1)
                            Divider(height: 1, color: OrbitColors.line),
                        ],
                      ],
                    ),
            ),
          ],
        );
      },
    );
  }
}

class _SideToggle extends StatelessWidget {
  const _SideToggle({required this.side, required this.onChanged});

  final String side;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    Widget item(String value, String label) {
      final active = side == value;
      final buy = value == 'buy';
      final color = buy ? OrbitColors.greenInk : OrbitColors.redInk;
      return Expanded(
        child: GestureDetector(
          onTap: () => onChanged(value),
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 200),
            height: 42,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.zero,
              gradient: active
                  ? (buy ? OrbitGrad.buyAccent : OrbitGrad.sellAccent)
                  : null,
              color: active ? null : OrbitColors.line,
              border: Border.all(
                color: active
                    ? Colors.transparent
                    : OrbitColors.line,
              ),
              boxShadow: active
                  ? [
                      BoxShadow(
                        color: color.withValues(alpha: 0.26),
                        blurRadius: 20,
                        spreadRadius: -6,
                      ),
                    ]
                  : null,
            ),
            child: Center(
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    buy ? Icons.arrow_upward_rounded : Icons.arrow_downward_rounded,
                    size: 15,
                    color: active
                        ? (buy && OrbitColors.isNight
                            ? const Color(0xFF04141A)
                            : Colors.white)
                        : color.withValues(alpha: 0.8),
                  ),
                  const SizedBox(width: 5),
                  Text(
                    label,
                    style: OrbitText.style(
                      12.5,
                      weight: FontWeight.w700,
                      color: active
                          ? (buy && OrbitColors.isNight
                              ? const Color(0xFF04141A)
                              : Colors.white)
                          : OrbitColors.dim,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    return Row(
      children: [
        item('buy', '买入 / 做多'),
        const SizedBox(width: 8),
        item('sell', '卖出 / 做空'),
      ],
    );
  }
}

class _PendingOrderRow extends StatelessWidget {
  const _PendingOrderRow({required this.order, required this.onCancel});

  final OrderRec order;
  final VoidCallback onCancel;

  @override
  Widget build(BuildContext context) {
    final buy = order.side == 'buy';
    final progress = order.sz > 0 ? (order.accFillSz / order.sz).clamp(0.0, 1.0) : 0.0;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        children: [
          GlowBadge(
            label: buy ? '买' : '卖',
            color: buy ? OrbitColors.greenInk : OrbitColors.redInk,
            fontSize: 8.5,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${order.ordType == 'limit' ? '限价' : '市价'} · ${order.px > 0 ? Fmt.price(order.px, decimals: 4) : '市价'}',
                  style: OrbitText.style(11, weight: FontWeight.w600, tabular: true),
                ),
                const SizedBox(height: 3),
                Text(
                  '数量 ${Fmt.amount(order.sz, maxDecimals: 4)} · 已成交 ${(progress * 100).toStringAsFixed(0)}%',
                  style: OrbitText.style(9, color: OrbitColors.mute, tabular: true),
                ),
              ],
            ),
          ),
          Text(
            order.stateLabel,
            style: OrbitText.style(9, color: OrbitColors.dim),
          ),
          const SizedBox(width: 6),
          GlassIconButton(
            icon: Icons.close_rounded,
            size: 28,
            onTap: onCancel,
          ),
        ],
      ),
    );
  }
}

class _PairPicker extends StatefulWidget {
  const _PairPicker({required this.state, required this.initialType});

  final OrbitState state;
  final InstType initialType;

  @override
  State<_PairPicker> createState() => _PairPickerState();
}

class _PairPickerState extends State<_PairPicker> {
  late InstType _type = widget.initialType;
  final TextEditingController _search = TextEditingController();

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final market = widget.state.market;
    final rows = market.listFor(_type, quote: 'USDT', query: _search.text);

    return SizedBox(
      height: MediaQuery.sizeOf(context).height * 0.7,
      child: Column(
        children: [
          Row(
            children: [
              Text('选择交易对', style: OrbitText.style(19, weight: FontWeight.w700)),
              const Spacer(),
              GlassIconButton(
                icon: Icons.close_rounded,
                size: 32,
                onTap: () => Navigator.pop(context),
              ),
            ],
          ),
          const SizedBox(height: 12),
          GlassSegmented(
            labels: const ['现货', '永续合约'],
            index: _type == InstType.spot ? 0 : 1,
            onChanged: (i) => setState(() {
              _type = i == 0 ? InstType.spot : InstType.swap;
            }),
            height: 38,
          ),
          const SizedBox(height: 10),
          Container(
            height: 42,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            decoration: BoxDecoration(
              color: OrbitColors.paper,
              border: Border.all(color: OrbitColors.paperLine, width: 0.5),
            ),
            child: Row(
              children: [
                Icon(Icons.search_rounded, size: 16, color: OrbitColors.inkMute),
                const SizedBox(width: 6),
                Expanded(
                  child: TextField(
                    controller: _search,
                    onChanged: (_) => setState(() {}),
                    cursorColor: OrbitColors.aquaInk,
                    style: OrbitText.style(12.5),
                    decoration: InputDecoration(
                      isDense: true,
                      border: InputBorder.none,
                      hintText: '搜索币种，例如 BTC、PEPE、SOL',
                      hintStyle: OrbitText.style(11, color: OrbitColors.mute),
                      contentPadding: const EdgeInsets.symmetric(vertical: 10),
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              Text(
                '${rows.length} 个 USDT 交易对',
                style: OrbitText.style(9, color: OrbitColors.mute),
              ),
              const Spacer(),
              Text(
                '全部币种',
                style: OrbitText.style(9, color: OrbitColors.aquaInk.withValues(alpha: 0.7)),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Expanded(
            child: rows.isEmpty
                ? Center(
                    child: Text(
                      '没有匹配的交易对',
                      style: OrbitText.style(11, color: OrbitColors.mute),
                    ),
                  )
                : ListView.builder(
                    itemCount: rows.length,
                    physics: const BouncingScrollPhysics(),
                    itemBuilder: (context, i) {
                      final ins = rows[i];
                      final ticker = market.tickerOf(_type, ins.instId);
                      final change = ticker?.changePct ?? 0;
                      return GestureDetector(
                        behavior: HitTestBehavior.opaque,
                        onTap: () => Navigator.pop(context, ins),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 7),
                          child: Row(
                            children: [
                              CoinAvatar(symbol: ins.base, size: 30),
                              const SizedBox(width: 9),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      '${ins.base}/${ins.quote}',
                                      style: OrbitText.style(12, weight: FontWeight.w700),
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      ins.instId,
                                      style: OrbitText.style(8.5, color: OrbitColors.mute),
                                    ),
                                  ],
                                ),
                              ),
                              Text(
                                ticker == null
                                    ? '--'
                                    : Fmt.price(ticker.last, decimals: ins.priceDecimals),
                                style: OrbitText.style(11.5, weight: FontWeight.w600, tabular: true),
                              ),
                              const SizedBox(width: 8),
                              SizedBox(
                                width: 52,
                                child: Text(
                                  ticker == null ? '--' : Fmt.pct(change),
                                  textAlign: TextAlign.right,
                                  style: OrbitText.style(
                                    9.5,
                                    weight: FontWeight.w600,
                                    color: OrbitColors.change(change),
                                    tabular: true,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

class _TicketOrder {
  const _TicketOrder({
    required this.instId,
    required this.tdMode,
    required this.side,
    required this.ordType,
    required this.sz,
    required this.px,
    required this.posSide,
    required this.tgtCcy,
    this.ccy,
    required this.priceLabel,
    required this.sizeLabel,
    required this.notional,
    required this.margin,
    required this.leverage,
  });

  final String instId;
  final String tdMode;
  final String side;
  final String ordType;
  final String sz;
  final String? px;
  final String? posSide;
  final String? tgtCcy;

  /// Margin currency for cross MARGIN orders; OKX rejects the request with
  /// `50014 Parameter ccy can not be empty` when it is omitted.
  final String? ccy;
  final String priceLabel;
  final String sizeLabel;
  final double notional;
  final double margin;
  final int leverage;
}
