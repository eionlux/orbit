import 'package:flutter/material.dart';

import '../../app_state.dart';
import '../../core/format.dart';
import '../../core/glass.dart';
import '../../core/theme.dart';
import '../../data/market_store.dart';
import '../../data/models.dart';
import '../settings/settings_page.dart';
import '../shell.dart';
import 'market_detail_page.dart';
import 'sparkline.dart';

class MarketsPage extends StatefulWidget {
  const MarketsPage({super.key});

  @override
  State<MarketsPage> createState() => _MarketsPageState();
}

class _MarketsPageState extends State<MarketsPage> {
  final TextEditingController _search = TextEditingController();
  InstType _type = InstType.spot;
  int _sort = 0; // 0 volume, 1 gainers, 2 losers
  String _quote = 'USDT';

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  void _openDetail(Instrument ins) {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => MarketDetailPage(instId: ins.instId, type: ins.type),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final state = OrbitScope.of(context);
    final market = state.market;

    return AnimatedBuilder(
      animation: market,
      builder: (context, _) {
        final rows = _sortedRows(market);

        return Padding(
          padding: const EdgeInsets.fromLTRB(8, 8, 8, orbitNavSpace - 10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('行情', style: OrbitText.title),
                      const SizedBox(height: 5),
                      Row(
                        children: [
                          StatusDot(
                            color: market.error != null
                                ? OrbitColors.redInk
                                : OrbitColors.greenInk,
                            size: 5,
                          ),
                          const SizedBox(width: 5),
                          Text(
                            market.error != null
                                ? '连接异常'
                                : 'OKX · ${market.totalPairs} 个交易对',
                            style: OrbitText.style(9.5, color: OrbitColors.muteOnDark),
                          ),
                        ],
                      ),
                    ],
                  ),
                  const Spacer(),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Text(
                        '更新 ${market.updatedLabel}',
                        style: OrbitText.style(9, color: OrbitColors.muteOnDark, tabular: true),
                      ),
                      const SizedBox(height: 6),
                      Row(
                        children: [
                          GlassIconButton(
                            icon: Icons.refresh_rounded,
                            size: 34,
                            onTap: () => market.refreshTickers(silent: false),
                          ),
                          const SizedBox(width: 6),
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
                ],
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: GlassSegmented(
                      labels: const ['现货', '永续合约'],
                      index: _type == InstType.spot ? 0 : 1,
                      onChanged: (i) {
                        setState(() {
                          _type = i == 0 ? InstType.spot : InstType.swap;
                          _sort = 0;
                        });
                      },
                      height: 40,
                    ),
                  ),
                  const SizedBox(width: 10),
                  GlassIconButton(
                    icon: Icons.key_rounded,
                    size: 40,
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(builder: (_) => const SettingsPage()),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              _SearchBar(controller: _search, onChanged: (_) => setState(() {})),
              const SizedBox(height: 10),
              SizedBox(
                height: 28,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  children: [
                    _FilterChip(
                      label: '成交额',
                      active: _sort == 0,
                      onTap: () => setState(() => _sort = 0),
                    ),
                    const SizedBox(width: 6),
                    _FilterChip(
                      label: '涨幅',
                      active: _sort == 1,
                      color: OrbitColors.greenInk,
                      onTap: () => setState(() => _sort = 1),
                    ),
                    const SizedBox(width: 6),
                    _FilterChip(
                      label: '跌幅',
                      active: _sort == 2,
                      color: OrbitColors.redInk,
                      onTap: () => setState(() => _sort = 2),
                    ),
                    const SizedBox(width: 12),
                    Container(width: 1, color: OrbitColors.line),
                    const SizedBox(width: 12),
                    for (final q in ['USDT', 'USDC', '全部'])
                      Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: _FilterChip(
                          label: q,
                          active: (q == '全部' && _quote.isEmpty) ||
                              (q != '全部' && _quote == q),
                          color: OrbitColors.violetInk,
                          onTap: () => setState(() {
                            _quote = q == '全部' ? '' : q;
                          }),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              if (market.ready && _search.text.trim().isEmpty && _sort == 0)
                _TopMovers(
                  instruments: _topMovers(market),
                  type: _type,
                  state: state,
                  onTap: _openDetail,
                ),
              if (market.ready && _search.text.trim().isEmpty && _sort == 0)
                const SizedBox(height: 12),
              Expanded(
                child: GlassPanel(
                  padding: EdgeInsets.zero,
                  radius: 22,
                  blur: 18,
                  fillOpacity: 0.065,
                  child: Column(
                    children: [
                      Padding(
                        padding: const EdgeInsets.fromLTRB(14, 12, 14, 9),
                        child: _TableHeader(
                          count: rows.length,
                          type: _type,
                          quote: _quote,
                        ),
                      ),
                      Container(height: 1, color: OrbitColors.line),
                      Expanded(
                        child: _buildList(state, rows),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _buildList(OrbitState state, List<Instrument> rows) {
    if (state.market.loading && !state.market.ready) {
      return const Center(child: OrbitLoader(size: 30, label: '正在同步全市场行情'));
    }
    if (state.market.error != null && !state.market.ready) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.cloud_off_rounded, color: OrbitColors.redInk, size: 26),
              const SizedBox(height: 12),
              Text(
                state.market.error!,
                textAlign: TextAlign.center,
                style: OrbitText.style(12, color: OrbitColors.dim, height: 1.5),
              ),
              const SizedBox(height: 14),
              Text(
                '可在设置中切换 API 节点',
                style: OrbitText.style(10, color: OrbitColors.mute),
              ),
            ],
          ),
        ),
      );
    }
    if (rows.isEmpty) {
      return Center(
        child: Text(
          '没有匹配的交易对',
          style: OrbitText.style(12, color: OrbitColors.mute),
        ),
      );
    }

    return ListView.builder(
      itemCount: rows.length,
      physics: const BouncingScrollPhysics(),
      itemBuilder: (context, i) {
        final ins = rows[i];
        final t = state.market.tickerOf(_type, ins.instId);
        return _MarketRow(
          instrument: ins,
          ticker: t,
          onTap: () => _openDetail(ins),
          showDivider: i != rows.length - 1,
        );
      },
    );
  }

  List<Instrument> _sortedRows(MarketStore market) {
    final rows = market
        .listFor(_type, quote: _quote.isEmpty ? null : _quote, query: _search.text)
        .toList();
    if (_sort == 0) return rows;
    rows.sort((a, b) {
      final ca = market.tickerOf(_type, a.instId)?.changePct ?? 0;
      final cb = market.tickerOf(_type, b.instId)?.changePct ?? 0;
      return _sort == 1 ? cb.compareTo(ca) : ca.compareTo(cb);
    });
    return rows;
  }

  List<Instrument> _topMovers(MarketStore market) {
    final rows = market
        .listFor(_type, quote: _quote.isEmpty ? null : _quote)
        .where((i) {
          final b = i.base.toUpperCase();
          return b != 'USDT' && b != 'USDC' && b != 'DAI';
        })
        .toList();
    rows.sort((a, b) {
      final ca = market.tickerOf(_type, a.instId)?.changePct ?? 0;
      final cb = market.tickerOf(_type, b.instId)?.changePct ?? 0;
      return cb.compareTo(ca);
    });
    return rows.take(3).toList();
  }
}

class _SearchBar extends StatelessWidget {
  const _SearchBar({required this.controller, required this.onChanged});

  final TextEditingController controller;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 44,
      padding: const EdgeInsets.symmetric(horizontal: 12),
      decoration: BoxDecoration(
        color: OrbitColors.paper,
        border: Border.all(color: OrbitColors.paperLine, width: 0.5),
      ),
      child: Row(
        children: [
          Icon(Icons.search_rounded, size: 18, color: OrbitColors.inkMute),
          const SizedBox(width: 7),
          Expanded(
            child: TextField(
              controller: controller,
              onChanged: onChanged,
              cursorColor: OrbitColors.aquaInk,
              style: OrbitText.style(13, weight: FontWeight.w500),
              decoration: InputDecoration(
                isDense: true,
                border: InputBorder.none,
                hintText: '搜索币种 / 合约，例如 BTC、PEPE、SOL',
                hintStyle: OrbitText.style(11.5, color: OrbitColors.mute),
                contentPadding: const EdgeInsets.symmetric(vertical: 11),
              ),
            ),
          ),
          if (controller.text.isNotEmpty)
            GestureDetector(
              onTap: () {
                controller.clear();
                onChanged('');
              },
              child: Icon(Icons.close_rounded, size: 16, color: OrbitColors.mute),
            ),
        ],
      ),
    );
  }
}

class _FilterChip extends StatelessWidget {
  const _FilterChip({
    required this.label,
    required this.active,
    required this.onTap,
    this.color,
  });

  final String label;
  final bool active;
  final VoidCallback onTap;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final c = OrbitColors.onPaper(color ?? OrbitColors.aquaInk);
    return GestureDetector(
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        padding: const EdgeInsets.symmetric(horizontal: 11),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: active ? c.withValues(alpha: 0.10) : OrbitColors.paper,
          border: Border.all(
            color: active ? c.withValues(alpha: 0.45) : OrbitColors.paperLine,
            width: active ? 1 : 0.5,
          ),
        ),
        child: Text(
          label,
          style: OrbitText.style(
            10.5,
            weight: active ? FontWeight.w600 : FontWeight.w500,
            color: active ? c : OrbitColors.inkDim,
          ),
        ),
      ),
    );
  }
}

class _TopMovers extends StatelessWidget {
  const _TopMovers({
    required this.instruments,
    required this.type,
    required this.state,
    required this.onTap,
  });

  final List<Instrument> instruments;
  final InstType type;
  final OrbitState state;
  final ValueChanged<Instrument> onTap;

  @override
  Widget build(BuildContext context) {
    if (instruments.isEmpty) return const SizedBox.shrink();
    return SizedBox(
      height: 78,
      child: Row(
        children: [
          for (var i = 0; i < instruments.length; i++) ...[
            if (i > 0) const SizedBox(width: 9),
            Expanded(
              child: Pressable(
                onTap: () => onTap(instruments[i]),
                child: Container(
                  padding: const EdgeInsets.fromLTRB(11, 9, 11, 8),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.zero,
                    gradient: OrbitGrad.glassSoft,
                    border: Border.all(color: OrbitColors.line),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          CoinAvatar(symbol: instruments[i].base, size: 18),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              instruments[i].base,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: OrbitText.style(11, weight: FontWeight.w700),
                            ),
                          ),
                          GlowBadge(
                            label: '领涨',
                            color: OrbitColors.greenInk,
                            fontSize: 7.5,
                          ),
                        ],
                      ),
                      const Spacer(),
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Expanded(
                            child: Text(
                              Fmt.pct(
                                state.market.tickerOf(type, instruments[i].instId)?.changePct ?? 0,
                              ),
                              style: OrbitText.style(
                                13,
                                weight: FontWeight.w700,
                                color: OrbitColors.greenInk,
                                tabular: true,
                              ),
                            ),
                          ),
                          Sparkline(
                            points: state.market
                                    .spark(instruments[i].instId)
                                    ?.map((c) => c.close)
                                    .toList() ??
                                const [],
                            color: OrbitColors.greenInk,
                            width: 36,
                            height: 18,
                            fill: false,
                            lineWidth: 1,
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _TableHeader extends StatelessWidget {
  const _TableHeader({
    required this.count,
    required this.type,
    required this.quote,
  });

  final int count;
  final InstType type;
  final String quote;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Expanded(
          flex: 5,
          child: Row(
            children: [
              Text(
                type == InstType.spot ? '现货' : '永续',
                style: OrbitText.style(10.5, weight: FontWeight.w600, color: OrbitColors.ink),
              ),
              const SizedBox(width: 6),
              Text(
                '$count',
                style: OrbitText.style(9, color: OrbitColors.mute, tabular: true),
              ),
              const SizedBox(width: 6),
              Text(
                quote.isEmpty ? '全部计价' : quote,
                style: OrbitText.style(9, color: OrbitColors.mute),
              ),
            ],
          ),
        ),
        Expanded(
          flex: 4,
          child: Text(
            '最新价',
            textAlign: TextAlign.right,
            style: OrbitText.style(9.5, color: OrbitColors.mute, letterSpacing: 0.3),
          ),
        ),
        Expanded(
          flex: 3,
          child: Text(
            '24H',
            textAlign: TextAlign.right,
            style: OrbitText.style(9.5, color: OrbitColors.mute, letterSpacing: 0.3),
          ),
        ),
      ],
    );
  }
}

class _MarketRow extends StatelessWidget {
  const _MarketRow({
    required this.instrument,
    required this.ticker,
    required this.onTap,
    required this.showDivider,
  });

  final Instrument instrument;
  final Ticker? ticker;
  final VoidCallback onTap;
  final bool showDivider;

  @override
  Widget build(BuildContext context) {
    final t = ticker;
    final change = t?.changePct ?? 0;
    final color = OrbitColors.change(change);

    return Column(
      children: [
        Pressable(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(14, 9, 14, 9),
            child: Row(
              children: [
                Expanded(
                  flex: 5,
                  child: Row(
                    children: [
                      CoinAvatar(symbol: instrument.base, size: 30),
                      const SizedBox(width: 9),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Flexible(
                                  child: Text(
                                    instrument.base,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: OrbitText.style(12.5, weight: FontWeight.w700),
                                  ),
                                ),
                                const SizedBox(width: 4),
                                if (instrument.type == InstType.swap)
                                  GlowBadge(label: '永续', color: OrbitColors.violetInk, fontSize: 7)
                                else
                                  Text(
                                    '/${instrument.quote}',
                                    style: OrbitText.style(9, color: OrbitColors.mute),
                                  ),
                              ],
                            ),
                            const SizedBox(height: 3),
                            Text(
                              '额 ${Fmt.compact(t?.quoteVolume ?? 0)}',
                              style: OrbitText.style(8.5, color: OrbitColors.mute, tabular: true),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  flex: 4,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Text(
                        t == null ? '--' : Fmt.price(t.last, decimals: instrument.priceDecimals),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: OrbitText.style(
                          12.5,
                          weight: FontWeight.w600,
                          tabular: true,
                          letterSpacing: -0.2,
                        ),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        '高 ${Fmt.price(t?.high24h ?? 0, decimals: instrument.priceDecimals)}',
                        style: OrbitText.style(8.5, color: OrbitColors.mute, tabular: true),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  flex: 3,
                  child: Align(
                    alignment: Alignment.centerRight,
                    child: Container(
                      padding: const EdgeInsets.fromLTRB(6, 4, 7, 4),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.zero,
                        color: color.withValues(alpha: 0.10),
                        border: Border.all(color: color.withValues(alpha: 0.22)),
                      ),
                      child: Text(
                        t == null ? '--' : Fmt.pct(change),
                        style: OrbitText.style(
                          10.5,
                          weight: FontWeight.w600,
                          color: color,
                          tabular: true,
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
        if (showDivider)
          Padding(
            padding: const EdgeInsets.only(left: 53),
            child: Container(height: 0.5, color: OrbitColors.line),
          ),
      ],
    );
  }
}
