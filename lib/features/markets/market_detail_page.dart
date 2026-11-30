import 'dart:async';

import 'package:flutter/material.dart';

import '../../app_state.dart';
import '../../core/background.dart';
import '../../core/format.dart';
import '../../core/glass.dart';
import '../../core/theme.dart';
import '../../data/models.dart';
import '../../data/okx_client.dart';
import '../trade/order_book.dart';
import 'candle_chart.dart';

class MarketDetailPage extends StatefulWidget {
  const MarketDetailPage({
    super.key,
    required this.instId,
    required this.type,
  });

  final String instId;
  final InstType type;

  @override
  State<MarketDetailPage> createState() => _MarketDetailPageState();
}

class _MarketDetailPageState extends State<MarketDetailPage> {
  static const _bars = [
    ('1m', '1分'),
    ('15m', '15分'),
    ('1H', '1时'),
    ('4H', '4时'),
    ('1D', '日线'),
  ];

  OrbitState? _state;
  bool _started = false;
  String _bar = '15m';
  List<Candle> _candles = const [];
  OrderBook? _book;
  bool _loading = true;
  String? _error;
  Timer? _timer;
  int _ticks = 0;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _state = OrbitScope.of(context);
    _load();
    _timer = Timer.periodic(const Duration(milliseconds: 2600), (_) {
      _ticks++;
      _loadCandles(silent: _ticks % 2 != 0);
      _loadBook();
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    await Future.wait([_loadCandles(), _loadBook()]);
    if (mounted) {
      setState(() => _loading = false);
    }
  }

  Future<void> _loadCandles({bool silent = false}) async {
    final api = _state?.api;
    if (api == null) return;
    try {
      final candles = await api.candles(
        widget.instId,
        bar: _bar,
        limit: 130,
      );
      if (!mounted) return;
      setState(() {
        _candles = candles;
        _error = null;
      });
    } catch (e) {
      if (!mounted || silent) return;
      setState(() {
        _error = e is OkxException ? e.message : 'K线加载失败';
        _loading = false;
      });
    }
  }

  Future<void> _loadBook() async {
    final api = _state?.api;
    if (api == null) return;
    try {
      final book = await api.orderBook(widget.instId, size: 20);
      if (!mounted) return;
      setState(() {
        _book = book;
        _loading = false;
      });
    } catch (_) {
      // Keep the last good book; the next tick will try again.
    }
  }

  void _setBar(String bar) {
    if (_bar == bar) return;
    setState(() {
      _bar = bar;
      _candles = const [];
    });
    _loadCandles();
  }

  void _goTrade(String side) {
    final state = _state;
    if (state == null) return;
    state.openTrade(instId: widget.instId, type: widget.type, side: side);
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final state = OrbitScope.of(context);
    final market = state.market;
    final instrument = market.instrument(widget.instId);

    return Scaffold(
      backgroundColor: Colors.transparent,
      body: OrbitBackground(
        child: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 560),
              child: AnimatedBuilder(
                animation: market,
                builder: (context, _) {
                  final ticker = market.tickerOf(widget.type, widget.instId);
                  final change = ticker?.changePct ?? 0;
                  final color = OrbitColors.change(change);
                  final base = instrument?.base ??
                      widget.instId.split('-').first;
                  final quote = instrument?.quote ??
                      (widget.instId.split('-').length > 1
                          ? widget.instId.split('-')[1]
                          : 'USDT');
                  final decimals = instrument?.priceDecimals ??
                      Fmt.decimalsForPrice(ticker?.last ?? 0);

                  return Column(
                    children: [
                      Padding(
                        padding: const EdgeInsets.fromLTRB(8, 6, 8, 6),
                        child: _header(base, quote, instrument),
                      ),
                      Expanded(
                        child: ListView(
                          padding: const EdgeInsets.fromLTRB(8, 4, 8, 20),
                          physics: const BouncingScrollPhysics(),
                          children: [
                            Row(
                              crossAxisAlignment: CrossAxisAlignment.end,
                              children: [
                                Flexible(
                                  child: Text(
                                    ticker == null
                                        ? '--'
                                        : Fmt.price(ticker.last, decimals: decimals),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: OrbitText.style(
                                      34,
                                      weight: FontWeight.w700,
                                      tabular: true,
                                      letterSpacing: -1,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Padding(
                                  padding: const EdgeInsets.only(bottom: 5),
                                  child: Container(
                                    padding: const EdgeInsets.fromLTRB(7, 4, 8, 4),
                                    decoration: BoxDecoration(
                                      color: color.withValues(alpha: 0.10),
                                      borderRadius: BorderRadius.zero,
                                      border: Border.all(
                                        color: color.withValues(alpha: 0.24),
                                      ),
                                    ),
                                    child: Text(
                                      ticker == null ? '--' : Fmt.pct(change),
                                      style: OrbitText.style(
                                        11,
                                        weight: FontWeight.w700,
                                        color: color,
                                        tabular: true,
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 3),
                            Text(
                              '≈ \$${Fmt.price(ticker?.last ?? 0, decimals: decimals)} · ${widget.type == InstType.swap ? 'USDT 本位永续' : '现货'}',
                              style: OrbitText.style(10, color: OrbitColors.muteOnDark),
                            ),
                            const SizedBox(height: 14),
                            _StatsRow(
                              ticker: ticker,
                              decimals: decimals,
                              base: base,
                            ),
                            const SizedBox(height: 14),
                            GlassPanel(
                              padding: const EdgeInsets.fromLTRB(12, 12, 6, 8),
                              radius: 22,
                              blur: 20,
                              child: Column(
                                children: [
                                  Padding(
                                    padding: const EdgeInsets.only(right: 6, bottom: 4),
                                    child: Row(
                                      children: [
                                        Text(
                                          'K 线',
                                          style: OrbitText.style(
                                            12,
                                            weight: FontWeight.w600,
                                          ),
                                        ),
                                        const SizedBox(width: 5),
                                        Text(
                                          _bar,
                                          style: OrbitText.style(9, color: OrbitColors.mute),
                                        ),
                                        const Spacer(),
                                        SizedBox(
                                          height: 26,
                                          child: ListView(
                                            scrollDirection: Axis.horizontal,
                                            shrinkWrap: true,
                                            children: [
                                              for (final b in _bars)
                                                Padding(
                                                  padding: const EdgeInsets.only(left: 4),
                                                  child: GestureDetector(
                                                    onTap: () => _setBar(b.$1),
                                                    child: AnimatedContainer(
                                                      duration: const Duration(milliseconds: 160),
                                                      padding: const EdgeInsets.symmetric(horizontal: 7),
                                                      alignment: Alignment.center,
                                                      decoration: BoxDecoration(
                                                        borderRadius: BorderRadius.zero,
                                                        color: _bar == b.$1
                                                            ? OrbitColors.aquaInk.withValues(alpha: 0.14)
                                                            : Colors.transparent,
                                                        border: Border.all(
                                                          color: _bar == b.$1
                                                              ? OrbitColors.aquaInk.withValues(alpha: 0.35)
                                                              : OrbitColors.line,
                                                        ),
                                                      ),
                                                      child: Text(
                                                        b.$2,
                                                        style: OrbitText.style(
                                                          9,
                                                          weight: _bar == b.$1
                                                              ? FontWeight.w600
                                                              : FontWeight.w500,
                                                          color: _bar == b.$1
                                                              ? OrbitColors.aquaInk
                                                              : OrbitColors.dim,
                                                        ),
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                            ],
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  if (_candles.isEmpty)
                                    SizedBox(
                                      height: 240,
                                      child: Center(
                                        child: _loading
                                            ? const OrbitLoader(size: 26)
                                            : Text(
                                                _error ?? '暂无K线数据',
                                                style: OrbitText.style(
                                                  11,
                                                  color: OrbitColors.mute,
                                                ),
                                              ),
                                      ),
                                    )
                                  else
                                    Padding(
                                      padding: const EdgeInsets.only(right: 4),
                                      child: CandleChart(
                                        candles: _candles,
                                        height: 250,
                                        priceDecimals: decimals,
                                        bar: _bar,
                                      ),
                                    ),
                                ],
                              ),
                            ),
                            const SizedBox(height: 14),
                            GlassPanel(
                              padding: const EdgeInsets.fromLTRB(14, 12, 14, 10),
                              radius: 22,
                              child: Column(
                                children: [
                                  Row(
                                    children: [
                                      Text(
                                        '盘口',
                                        style: OrbitText.style(
                                          12,
                                          weight: FontWeight.w600,
                                        ),
                                      ),
                                      const SizedBox(width: 6),
                                      Text(
                                        '深度 8 档',
                                        style: OrbitText.style(9, color: OrbitColors.mute),
                                      ),
                                      const Spacer(),
                                      Text(
                                        '实时盘口',
                                        style: OrbitText.style(9, color: OrbitColors.greenInk),
                                      ),
                                      const SizedBox(width: 4),
                                      const StatusDot(size: 4),
                                    ],
                                  ),
                                  const SizedBox(height: 6),
                                  OrderBookView(
                                    book: _book,
                                    priceDecimals: decimals,
                                    rows: 7,
                                    rowHeight: 19,
                                    base: base,
                                    quote: quote,
                                    lastPrice: ticker?.last,
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(height: 14),
                            _InfoCard(
                              instrument: instrument,
                              ticker: ticker,
                              decimals: decimals,
                            ),
                          ],
                        ),
                      ),
                      _bottomActions(base, quote),
                    ],
                  );
                },
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _header(String base, String quote, Instrument? instrument) {
    return Row(
      children: [
        GlassIconButton(
          icon: Icons.arrow_back_ios_new_rounded,
          size: 36,
          onTap: () => Navigator.of(context).pop(),
        ),
        const SizedBox(width: 10),
        CoinAvatar(symbol: base, size: 34),
        const SizedBox(width: 9),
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
                  label: widget.type == InstType.swap ? '永续' : '现货',
                  color: widget.type == InstType.swap
                      ? OrbitColors.violetInk
                      : OrbitColors.aquaInk,
                  fontSize: 8,
                ),
              ],
            ),
            const SizedBox(height: 3),
            Text(
              instrument?.instId ?? widget.instId,
              style: OrbitText.style(9, color: OrbitColors.mute, letterSpacing: 0.3),
            ),
          ],
        ),
        const Spacer(),
        GlassIconButton(
          icon: Icons.bolt_rounded,
          size: 36,
          color: OrbitColors.aquaInk,
          onTap: () => _goTrade('buy'),
        ),
      ],
    );
  }

  Widget _bottomActions(String base, String quote) {
    return Container(
      padding: const EdgeInsets.fromLTRB(18, 8, 18, 12),
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [
            OrbitColors.bg.withValues(alpha: 0.0),
            OrbitColors.bg.withValues(alpha: 0.92),
          ],
        ),
      ),
      child: SafeArea(
        top: false,
        child: Row(
          children: [
            Expanded(
              child: GlassButton(
                label: '买入 $base',
                gradient: OrbitColors.isNight ? OrbitGrad.buy : OrbitGrad.buyInk,
                height: 48,
                fontSize: 13.5,
                icon: Icons.arrow_upward_rounded,
                onTap: () => _goTrade('buy'),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: GlassButton(
                label: '卖出 $base',
                gradient:
                    OrbitColors.isNight ? OrbitGrad.sell : OrbitGrad.sellInk,
                textColor: Colors.white,
                height: 48,
                fontSize: 13.5,
                icon: Icons.arrow_downward_rounded,
                onTap: () => _goTrade('sell'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _StatsRow extends StatelessWidget {
  const _StatsRow({
    required this.ticker,
    required this.decimals,
    required this.base,
  });

  final Ticker? ticker;
  final int decimals;
  final String base;

  @override
  Widget build(BuildContext context) {
    return GlassPanel(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
      radius: 18,
      blur: 16,
      child: Row(
        children: [
          _StatCell(
            label: '24H 最高',
            value: Fmt.price(ticker?.high24h ?? 0, decimals: decimals),
          ),
          _StatCell(
            label: '24H 最低',
            value: Fmt.price(ticker?.low24h ?? 0, decimals: decimals),
          ),
          _StatCell(
            label: '24H 成交额',
            value: Fmt.compact(ticker?.quoteVolume ?? 0),
          ),
          _StatCell(
            label: '24H 成交量',
            value: '${Fmt.compact(ticker?.vol24h ?? 0)} $base',
            last: true,
          ),
        ],
      ),
    );
  }
}

class _StatCell extends StatelessWidget {
  const _StatCell({
    required this.label,
    required this.value,
    this.last = false,
  });

  final String label;
  final String value;
  final bool last;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Padding(
        padding: EdgeInsets.only(right: last ? 0 : 6),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              label,
              style: OrbitText.style(8, color: OrbitColors.mute, letterSpacing: 0.2),
            ),
            const SizedBox(height: 4),
            Text(
              value,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: OrbitText.style(
                10.5,
                weight: FontWeight.w600,
                tabular: true,
                letterSpacing: -0.2,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _InfoCard extends StatelessWidget {
  const _InfoCard({
    required this.instrument,
    required this.ticker,
    required this.decimals,
  });

  final Instrument? instrument;
  final Ticker? ticker;
  final int decimals;

  @override
  Widget build(BuildContext context) {
    final ins = instrument;
    return GlassPanel(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
      radius: 20,
      blur: 16,
      child: Column(
        children: [
          KeyValueRow(
            label: '交易对',
            value: ins?.instId ?? '--',
          ),
          KeyValueRow(
            label: '价格精度',
            value: ins?.tickSz ?? '--',
          ),
          KeyValueRow(
            label: '最小下单量',
            value: ins == null ? '--' : '${ins.minSz} ${ins.type == InstType.swap ? '张' : ins.base}',
          ),
          if (ins?.type == InstType.swap)
            KeyValueRow(
              label: '合约面值',
              value: '${ins?.ctVal ?? '--'} ${ins?.ctValCcy ?? ''} / 张',
            ),
          KeyValueRow(
            label: '计价货币',
            value: ins?.quote ?? 'USDT',
          ),
          KeyValueRow(
            label: '数据来源',
            value: 'OKX v5 API',
            valueColor: OrbitColors.aquaInk,
          ),
        ],
      ),
    );
  }
}
