import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/format.dart';
import '../../core/theme.dart';
import '../../data/models.dart';

class CandleChart extends StatefulWidget {
  const CandleChart({
    super.key,
    required this.candles,
    this.height = 260,
    this.priceDecimals = 2,
    this.bar = '15m',
    this.showVolume = true,
  });

  final List<Candle> candles;
  final double height;
  final int priceDecimals;
  final String bar;
  final bool showVolume;

  @override
  State<CandleChart> createState() => _CandleChartState();
}

class _CandleChartState extends State<CandleChart> {
  int? _selected;

  @override
  void didUpdateWidget(covariant CandleChart oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (_selected != null && _selected! >= widget.candles.length) {
      _selected = null;
    }
  }

  void _select(Offset local, double width) {
    const left = 4.0;
    const right = 52.0;
    final chartW = width - left - right;
    if (chartW <= 0) return;
    final step = chartW / math.max(1, widget.candles.length);
    final idx = ((local.dx - left) / step).floor();
    if (idx < 0 || idx >= widget.candles.length) return;
    if (_selected != idx) setState(() => _selected = idx);
  }

  @override
  Widget build(BuildContext context) {
    if (widget.candles.isEmpty) {
      return SizedBox(
        height: widget.height,
        child: Center(
          child: Text(
            '暂无K线数据',
            style: OrbitText.style(12, color: OrbitColors.mute),
          ),
        ),
      );
    }

    return SizedBox(
      height: widget.height,
      width: double.infinity,
      child: LayoutBuilder(
        builder: (context, constraints) {
          final width = constraints.maxWidth;
          return MouseRegion(
            onHover: (event) => _select(event.localPosition, width),
            onExit: (_) => setState(() => _selected = null),
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onHorizontalDragStart: (d) => _select(d.localPosition, width),
              onHorizontalDragUpdate: (d) => _select(d.localPosition, width),
              onHorizontalDragEnd: (_) => setState(() => _selected = null),
              onTapDown: (d) => _select(d.localPosition, width),
              onTapUp: (_) => setState(() => _selected = null),
              child: CustomPaint(
                painter: _CandlePainter(
                  candles: widget.candles,
                  selected: _selected,
                  priceDecimals: widget.priceDecimals,
                  bar: widget.bar,
                  showVolume: widget.showVolume,
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class _CandlePainter extends CustomPainter {
  _CandlePainter({
    required this.candles,
    required this.selected,
    required this.priceDecimals,
    required this.bar,
    required this.showVolume,
  });

  final List<Candle> candles;
  final int? selected;
  final int priceDecimals;
  final String bar;
  final bool showVolume;

  @override
  void paint(Canvas canvas, Size size) {
    if (candles.isEmpty) return;

    final left = 4.0;
    final right = 54.0;
    final top = 10.0;
    final bottom = size.height - (showVolume ? 34 : 22);
    final rect = Rect.fromLTRB(left, top, size.width - right, bottom);

    var high = candles.first.high;
    var low = candles.first.low;
    for (final c in candles) {
      high = math.max(high, c.high);
      low = math.min(low, c.low);
    }
    if (high == low) {
      high += high.abs() * 0.01 + 0.0001;
      low -= low.abs() * 0.01 + 0.0001;
    }
    final pad = (high - low) * 0.10;
    high += pad;
    low -= pad;

    double yFor(double price) =>
        rect.bottom - (price - low) / (high - low) * rect.height;

    // Grid + right axis labels.
    final gridPaint = Paint()
      ..color = OrbitColors.line
      ..strokeWidth = 0.7;
    final axisStyle = OrbitText.style(9, color: OrbitColors.mute, tabular: true);
    for (var i = 0; i <= 4; i++) {
      final t = i / 4;
      final y = rect.top + rect.height * t;
      canvas.drawLine(Offset(rect.left, y), Offset(rect.right, y), gridPaint);
      final price = high - (high - low) * t;
      final tp = _layout(
        Fmt.price(price, decimals: priceDecimals),
        axisStyle,
      );
      tp.paint(canvas, Offset(rect.right + 8, y - tp.height / 2));
    }

    final n = candles.length;
    final step = rect.width / n;
    final bodyW = math.max(1.2, step * 0.62);

    // Volume strip.
    if (showVolume) {
      var maxVol = 0.0;
      for (final c in candles) {
        maxVol = math.max(maxVol, c.volume);
      }
      if (maxVol > 0) {
        final volTop = rect.bottom + 8;
        final volH = math.min(14.0, size.height - volTop - 12);
        for (var i = 0; i < n; i++) {
          final c = candles[i];
          final h = (c.volume / maxVol) * volH;
          final x = rect.left + step * i + step / 2;
          canvas.drawRect(
            Rect.fromLTWH(x - bodyW / 2, volTop + (volH - h), bodyW, h),
            Paint()
              ..color = (c.up ? OrbitColors.greenInk : OrbitColors.redInk)
                  .withValues(alpha: 0.16),
          );
        }
      }
    }

    // Candles.
    for (var i = 0; i < n; i++) {
      final c = candles[i];
      final x = rect.left + step * i + step / 2;
      final color = c.up ? OrbitColors.greenInk : OrbitColors.redInk;
      final wick = Paint()..color = color.withValues(alpha: 0.55);
      canvas.drawLine(Offset(x, yFor(c.high)), Offset(x, yFor(c.low)), wick);

      final openY = yFor(c.open);
      final closeY = yFor(c.close);
      final bodyRect = Rect.fromLTRB(
        x - bodyW / 2,
        math.min(openY, closeY),
        x + bodyW / 2,
        math.max(openY, closeY),
      );
      final body = Paint()
        ..color = color.withValues(alpha: c.up ? 0.78 : 0.72);
      if (bodyRect.height < 1.5) {
        canvas.drawLine(
          Offset(bodyRect.left, bodyRect.top),
          Offset(bodyRect.right, bodyRect.top),
          body,
        );
      } else {
        canvas.drawRRect(
          RRect.fromRectAndRadius(bodyRect, const Radius.circular(1.5)),
          body,
        );
        canvas.drawRRect(
          RRect.fromRectAndRadius(bodyRect, const Radius.circular(1.5)),
          Paint()
            ..style = PaintingStyle.stroke
            ..strokeWidth = 0.6
            ..color = color.withValues(alpha: 0.9),
        );
      }
    }

    // Moving average 7.
    _drawMa(canvas, rect, step, 7, OrbitColors.aquaInk, low, high);
    _drawMa(canvas, rect, step, 25, OrbitColors.violetInk.withValues(alpha: 0.7), low, high);

    // Last price line.
    final last = candles.last.close;
    final lastY = yFor(last);
    final dashed = Paint()
      ..color = OrbitColors.aquaInk.withValues(alpha: 0.55)
      ..strokeWidth = 0.8;
    _drawDashed(canvas, Offset(rect.left, lastY), Offset(rect.right, lastY), dashed);
    final lastTag = Fmt.price(last, decimals: priceDecimals);
    final tagStyle = OrbitText.style(9, weight: FontWeight.w700, color: OrbitColors.aquaInk, tabular: true);
    final tag = _layout(lastTag, tagStyle);
    final tagRect = RRect.fromRectAndRadius(
      Rect.fromLTWH(
        rect.right + 4,
        lastY - 8,
        math.max(44.0, tag.width + 10),
        16,
      ),
      const Radius.circular(5),
    );
    canvas.drawRRect(
      tagRect,
      Paint()..color = const Color(0xFF0C1720).withValues(alpha: 0.92),
    );
    canvas.drawRRect(
      tagRect,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 0.7
        ..color = OrbitColors.aquaInk.withValues(alpha: 0.45),
    );
    tag.paint(canvas, Offset(tagRect.left + 5, tagRect.top + 3));

    // Time labels.
    final timeStyle = OrbitText.style(9, color: OrbitColors.mute, tabular: true);
    final useDate = bar.contains('D') || bar.contains('W') || bar.contains('M');
    final fmt = DateFormat(useDate ? 'MM-dd' : 'HH:mm');
    final labelIdx = <int>{
      0,
      n ~/ 2,
      n - 1,
    };
    for (final i in labelIdx) {
      if (i < 0 || i >= n) continue;
      final label = fmt.format(
        DateTime.fromMillisecondsSinceEpoch(candles[i].ts),
      );
      final tp = _layout(label, timeStyle);
      var x = rect.left + step * i + step / 2 - tp.width / 2;
      x = x.clamp(rect.left, size.width - 56).toDouble();
      tp.paint(canvas, Offset(x, size.height - 12));
    }

    // Crosshair.
    final sel = selected;
    if (sel != null && sel >= 0 && sel < n) {
      final c = candles[sel];
      final x = rect.left + step * sel + step / 2;
      final cross = Paint()
        ..color = OrbitColors.ink.withValues(alpha: 0.30)
        ..strokeWidth = 0.9;
      _drawDashed(canvas, Offset(x, rect.top), Offset(x, rect.bottom), cross);

      final cy = yFor(c.close);
      _drawDashed(canvas, Offset(rect.left, cy), Offset(rect.right, cy), cross);

      final time = DateFormat('MM-dd HH:mm')
          .format(DateTime.fromMillisecondsSinceEpoch(c.ts));
      final lines = [
        time,
        'O ${Fmt.price(c.open, decimals: priceDecimals)}   H ${Fmt.price(c.high, decimals: priceDecimals)}',
        'L ${Fmt.price(c.low, decimals: priceDecimals)}   C ${Fmt.price(c.close, decimals: priceDecimals)}',
      ];
      const boxW = 186.0;
      const boxH = 48.0;
      var bx = x + 10;
      if (bx + boxW > rect.right) bx = x - boxW - 10;
      final by = math.max(rect.top + 2, math.min(cy - boxH - 8, rect.bottom - boxH));
      final box = RRect.fromRectAndRadius(
        Rect.fromLTWH(bx, by, boxW, boxH),
        const Radius.circular(8),
      );
      canvas.drawRRect(
        box,
        Paint()..color = const Color(0xFF05080F).withValues(alpha: 0.82),
      );
      canvas.drawRRect(
        box,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 0.7
          ..color = Colors.white.withValues(alpha: 0.18),
      );
      for (var i = 0; i < lines.length; i++) {
        final tp = _layout(
          lines[i],
          OrbitText.style(
            i == 0 ? 8.5 : 9,
            color: i == 0 ? OrbitColors.dim : OrbitColors.ink.withValues(alpha: 0.9),
            tabular: true,
          ),
        );
        tp.paint(canvas, Offset(bx + 8, by + 7 + i * 13));
      }
    }
  }

  void _drawMa(
    Canvas canvas,
    Rect rect,
    double step,
    int period,
    Color color,
    double low,
    double high,
  ) {
    if (candles.length < period) return;
    final points = <Offset>[];
    for (var i = period - 1; i < candles.length; i++) {
      var sum = 0.0;
      for (var j = i - period + 1; j <= i; j++) {
        sum += candles[j].close;
      }
      final avg = sum / period;
      points.add(Offset(
        rect.left + step * i + step / 2,
        rect.bottom - (avg - low) / (high - low) * rect.height,
      ));
    }
    if (points.length < 2) return;
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1
      ..color = color.withValues(alpha: 0.7);
    final path = Path()..moveTo(points.first.dx, points.first.dy);
    for (var i = 1; i < points.length; i++) {
      path.lineTo(points[i].dx, points[i].dy);
    }
    canvas.drawPath(path, paint);
  }

  @override
  bool shouldRepaint(covariant _CandlePainter oldDelegate) {
    return oldDelegate.selected != selected ||
        oldDelegate.candles != candles ||
        oldDelegate.priceDecimals != priceDecimals;
  }
}

TextPainter _layout(String text, TextStyle style) {
  final tp = TextPainter(
    text: TextSpan(text: text, style: style),
    textDirection: ui.TextDirection.ltr,
    maxLines: 1,
  )..layout();
  return tp;
}

void _drawDashed(Canvas canvas, Offset start, Offset end, Paint paint) {
  final total = (end - start).distance;
  const dash = 4.0;
  const gap = 3.0;
  final direction = (end - start) / total;
  var distance = 0.0;
  while (distance < total) {
    final a = start + direction * distance;
    final b = start + direction * math.min(distance + dash, total);
    canvas.drawLine(a, b, paint);
    distance += dash + gap;
  }
}
