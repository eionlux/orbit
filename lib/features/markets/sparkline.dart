import 'dart:math' as math;

import 'package:flutter/material.dart';

class Sparkline extends StatelessWidget {
  const Sparkline({
    super.key,
    required this.points,
    required this.color,
    this.height = 34,
    this.width = 90,
    this.lineWidth = 1.4,
    this.fill = true,
  });

  final List<double> points;
  final Color color;
  final double height;
  final double width;
  final double lineWidth;
  final bool fill;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: width,
      height: height,
      child: CustomPaint(
        painter: _SparkPainter(
          points: points,
          color: color,
          lineWidth: lineWidth,
          fill: fill,
        ),
      ),
    );
  }
}

class _SparkPainter extends CustomPainter {
  _SparkPainter({
    required this.points,
    required this.color,
    required this.lineWidth,
    required this.fill,
  });

  final List<double> points;
  final Color color;
  final double lineWidth;
  final bool fill;

  @override
  void paint(Canvas canvas, Size size) {
    if (points.length < 2) {
      final flat = Paint()
        ..color = color.withValues(alpha: 0.3)
        ..strokeWidth = 1;
      canvas.drawLine(
        Offset(0, size.height / 2),
        Offset(size.width, size.height / 2),
        flat,
      );
      return;
    }

    var min = points.first;
    var max = points.first;
    for (final p in points) {
      min = math.min(min, p);
      max = math.max(max, p);
    }
    if (max == min) {
      max += 0.0001;
      min -= 0.0001;
    }

    final path = Path();
    final fillPath = Path();
    final n = points.length;
    final stepX = size.width / (n - 1);
    for (var i = 0; i < n; i++) {
      final x = stepX * i;
      final y = size.height - 2 - (points[i] - min) / (max - min) * (size.height - 4);
      if (i == 0) {
        path.moveTo(x, y);
        fillPath
          ..moveTo(x, size.height)
          ..lineTo(x, y);
      } else {
        path.lineTo(x, y);
        fillPath.lineTo(x, y);
      }
    }
    fillPath
      ..lineTo(size.width, size.height)
      ..close();

    if (fill) {
      canvas.drawPath(
        fillPath,
        Paint()
          ..shader = LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [
              color.withValues(alpha: 0.16),
              color.withValues(alpha: 0.0),
            ],
          ).createShader(Offset.zero & size),
      );
    }

    canvas.drawPath(
      path,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = lineWidth
        ..strokeCap = StrokeCap.round
        ..shader = LinearGradient(
          colors: [color.withValues(alpha: 0.45), color],
        ).createShader(Offset.zero & size),
    );

    final last = Offset(stepX * (n - 1), size.height -
        2 -
        (points.last - min) / (max - min) * (size.height - 4));
    canvas.drawCircle(
      last,
      2.2,
      Paint()
        ..color = color
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 6),
    );
    canvas.drawCircle(last, 1.8, Paint()..color = color);
  }

  @override
  bool shouldRepaint(covariant _SparkPainter oldDelegate) =>
      oldDelegate.points != points ||
      oldDelegate.color != color ||
      oldDelegate.lineWidth != lineWidth;
}
