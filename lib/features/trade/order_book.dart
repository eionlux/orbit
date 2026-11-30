import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../core/format.dart';
import '../../core/theme.dart';
import '../../data/models.dart';

class OrderBookView extends StatelessWidget {
  const OrderBookView({
    super.key,
    required this.book,
    this.priceDecimals = 2,
    this.rows = 8,
    this.rowHeight = 18,
    this.base = '',
    this.quote = 'USDT',
    this.onPriceTap,
    this.showHeader = true,
    this.lastPrice,
  });

  final OrderBook? book;
  final int priceDecimals;
  final int rows;
  final double rowHeight;
  final String base;
  final String quote;
  final ValueChanged<double>? onPriceTap;
  final bool showHeader;
  final double? lastPrice;

  @override
  Widget build(BuildContext context) {
    final b = book;
    if (b == null || (b.asks.isEmpty && b.bids.isEmpty)) {
      return SizedBox(
        height: rowHeight * (rows * 2 + 1),
        child: Center(
          child: Text(
            '盘口同步中…',
            style: OrbitText.style(11.5, color: OrbitColors.mute),
          ),
        ),
      );
    }

    final asks = b.asks.take(rows).toList();
    final bids = b.bids.take(rows).toList();

    var askCum = 0.0;
    final askDepth = <double>[];
    for (final l in asks) {
      askCum += l.size;
      askDepth.add(askCum);
    }
    var bidCum = 0.0;
    final bidDepth = <double>[];
    for (final l in bids) {
      bidCum += l.size;
      bidDepth.add(bidCum);
    }
    final maxDepth = math.max(
      askDepth.isNotEmpty ? askDepth.last : 1,
      bidDepth.isNotEmpty ? bidDepth.last : 1,
    );

    final last = lastPrice ?? (b.bestAsk + b.bestBid) / 2;
    final prev = b.bestBid;
    final lastUp = last >= prev;

    return LayoutBuilder(
      builder: (context, constraints) {
        final width = constraints.maxWidth;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (showHeader)
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Row(
                  children: [
                    Text(
                      '价格($quote)',
                      style: OrbitText.style(9, color: OrbitColors.mute, letterSpacing: 0.3),
                    ),
                    const Spacer(),
                    Text(
                      '数量(${base.isEmpty ? '—' : base})',
                      style: OrbitText.style(9, color: OrbitColors.mute, letterSpacing: 0.3),
                    ),
                  ],
                ),
              ),
            for (var i = asks.length - 1; i >= 0; i--)
              _BookRow(
                price: asks[i].price,
                size: asks[i].size,
                fraction: maxDepth > 0 ? askDepth[i] / maxDepth : 0,
                color: OrbitColors.redInk,
                priceDecimals: priceDecimals,
                height: rowHeight,
                width: width,
                side: 'ask',
                onTap: onPriceTap,
              ),
            Container(
              height: rowHeight + 4,
              padding: const EdgeInsets.symmetric(horizontal: 2),
              child: Row(
                children: [
                  Text(
                    Fmt.price(last, decimals: priceDecimals),
                    style: OrbitText.style(
                      rowHeight - 2,
                      weight: FontWeight.w700,
                      color: lastUp ? OrbitColors.greenInk : OrbitColors.redInk,
                      tabular: true,
                    ),
                  ),
                  const SizedBox(width: 8),
                  if (b.spread > 0)
                    Text(
                      '点差 ${Fmt.price(b.spread, decimals: priceDecimals)}',
                      style: OrbitText.style(9, color: OrbitColors.mute),
                    ),
                  const Spacer(),
                  Container(
                    width: 22,
                    height: 1,
                    color: OrbitColors.line,
                  ),
                ],
              ),
            ),
            for (var i = 0; i < bids.length; i++)
              _BookRow(
                price: bids[i].price,
                size: bids[i].size,
                fraction: maxDepth > 0 ? bidDepth[i] / maxDepth : 0,
                color: OrbitColors.greenInk,
                priceDecimals: priceDecimals,
                height: rowHeight,
                width: width,
                side: 'bid',
                onTap: onPriceTap,
              ),
          ],
        );
      },
    );
  }
}

class _BookRow extends StatelessWidget {
  const _BookRow({
    required this.price,
    required this.size,
    required this.fraction,
    required this.color,
    required this.priceDecimals,
    required this.height,
    required this.width,
    required this.side,
    this.onTap,
  });

  final double price;
  final double size;
  final double fraction;
  final Color color;
  final int priceDecimals;
  final double height;
  final double width;
  final String side;
  final ValueChanged<double>? onTap;

  @override
  Widget build(BuildContext context) {
    final row = SizedBox(
      height: height,
      child: Stack(
        children: [
          Positioned.fill(
            child: Align(
              alignment: Alignment.centerRight,
              child: FractionallySizedBox(
                widthFactor: fraction.clamp(0.0, 1.0).toDouble(),
                child: Container(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.centerLeft,
                      end: Alignment.centerRight,
                      colors: [
                        color.withValues(alpha: 0.0),
                        color.withValues(alpha: 0.10),
                      ],
                    ),
                    border: Border(
                      right: BorderSide(
                        color: color.withValues(alpha: 0.25),
                        width: 0.6,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 2),
            child: Row(
              children: [
                Text(
                  Fmt.price(price, decimals: priceDecimals),
                  style: OrbitText.style(
                    height - 4.5,
                    weight: FontWeight.w600,
                    color: color,
                    tabular: true,
                  ),
                ),
                const Spacer(),
                Text(
                  Fmt.amount(size, maxDecimals: 4),
                  style: OrbitText.style(
                    height - 4.5,
                    color: OrbitColors.dim,
                    tabular: true,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );

    if (onTap == null) return row;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: () => onTap!(price),
      child: row,
    );
  }
}
