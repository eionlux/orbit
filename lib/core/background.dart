import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'theme.dart';

/// The app's ground: a flat, quiet canvas. The aurora is gone — cards are
/// paper now, and the only surface that still refracts anything is the dock.
class OrbitBackground extends StatelessWidget {
  const OrbitBackground({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return ColoredBox(color: OrbitColors.canvas, child: child);
  }
}

/// Decorative orbit rings placed inside hero cards.
class OrbitRings extends StatelessWidget {
  const OrbitRings({
    super.key,
    this.size = 170,
    this.color,
    this.opacity = 0.2,
  });

  final double size;
  final Color? color;
  final double opacity;

  @override
  Widget build(BuildContext context) {
    return IgnorePointer(
      child: CustomPaint(
        size: Size(size, size),
        painter: _RingPainter(
          color: color ?? OrbitColors.aquaInk,
          opacity: opacity,
        ),
      ),
    );
  }
}

class _RingPainter extends CustomPainter {
  _RingPainter({required this.color, required this.opacity});

  final Color color;
  final double opacity;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 0.9
      ..color = color.withValues(alpha: opacity * 0.45);

    for (var i = 0; i < 3; i++) {
      final r = size.width * (0.22 + i * 0.12);
      canvas.drawCircle(center, r, paint);
    }

    canvas.save();
    canvas.translate(center.dx, center.dy);
    canvas.rotate(-0.46);

    final orbit = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.3
      ..shader = LinearGradient(
        colors: [
          color.withValues(alpha: 0),
          color.withValues(alpha: opacity),
          OrbitColors.violetInk.withValues(alpha: opacity * 0.7),
          color.withValues(alpha: 0),
        ],
      ).createShader(Rect.fromCenter(
        center: Offset.zero,
        width: size.width * 0.9,
        height: size.height * 0.42,
      ));
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset.zero,
        width: size.width * 0.9,
        height: size.height * 0.42,
      ),
      orbit,
    );
    canvas.restore();

    final dotAngle = 2.1;
    final dot = Offset(
      center.dx + math.cos(dotAngle) * size.width * 0.44,
      center.dy + math.sin(dotAngle) * size.height * 0.21,
    );
    canvas.drawCircle(
      dot,
      2.2,
      Paint()..color = color.withValues(alpha: opacity * 1.6),
    );
  }

  @override
  bool shouldRepaint(covariant _RingPainter oldDelegate) =>
      oldDelegate.color != color || oldDelegate.opacity != opacity;
}
