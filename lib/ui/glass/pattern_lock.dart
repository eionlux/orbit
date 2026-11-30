import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../core/glass.dart';
import '../../core/theme.dart';

/// A 3×3 Android-style pattern lock. Drag between dots and lift to submit.
///
/// The pattern is reported as node indices `0..8` in the order they were
/// touched; the caller converts it into the unlock secret.
class PatternLock extends StatefulWidget {
  const PatternLock({
    super.key,
    required this.onCompleted,
    this.size = 250,
    this.error = false,
    this.enabled = true,
  });

  final ValueChanged<List<int>> onCompleted;
  final double size;
  final bool error;
  final bool enabled;

  @override
  State<PatternLock> createState() => PatternLockState();
}

class PatternLockState extends State<PatternLock> {
  final List<int> _selected = [];
  Offset? _cursor;

  /// Clears the trace so the next attempt starts from a blank grid.
  void reset() {
    if (!mounted) return;
    setState(() {
      _selected.clear();
      _cursor = null;
    });
  }

  double get _pad => widget.size * 0.16;
  double get _step => (widget.size - _pad * 2) / 2;
  double get _hitRadius => widget.size * 0.105;

  Offset _centerOf(int i) {
    final row = i ~/ 3;
    final col = i % 3;
    return Offset(_pad + col * _step, _pad + row * _step);
  }

  /// Corner-to-corner moves cross a middle node; Android inserts that node.
  static const Map<String, int> _between = {
    '02': 1, '20': 1,
    '06': 3, '60': 3,
    '08': 4, '80': 4,
    '17': 4, '71': 4,
    '26': 4, '62': 4,
    '28': 5, '82': 5,
    '35': 4, '53': 4,
    '68': 7, '86': 7,
  };

  void _add(int index) {
    if (_selected.contains(index)) return;
    if (_selected.isNotEmpty) {
      final key = '${_selected.last}$index';
      final mid = _between[key];
      if (mid != null && !_selected.contains(mid)) _selected.add(mid);
    }
    _selected.add(index);
  }

  int? _hitTest(Offset local) {
    for (var i = 0; i < 9; i++) {
      if ((local - _centerOf(i)).distance <= _hitRadius) return i;
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onPanStart: widget.enabled
          ? (d) {
              setState(() {
                _selected.clear();
                _cursor = d.localPosition;
                final hit = _hitTest(d.localPosition);
                if (hit != null) _add(hit);
              });
            }
          : null,
      onPanUpdate: widget.enabled
          ? (d) {
              final hit = _hitTest(d.localPosition);
              setState(() {
                _cursor = d.localPosition;
                if (hit != null) _add(hit);
              });
            }
          : null,
      onPanEnd: widget.enabled
          ? (_) {
              setState(() => _cursor = null);
              if (_selected.length >= 4) {
                widget.onCompleted(List<int>.of(_selected));
              } else {
                reset();
              }
            }
          : null,
      onPanCancel: widget.enabled ? reset : null,
      child: SizedBox(
        width: widget.size,
        height: widget.size,
        child: CustomPaint(
          painter: _PatternPainter(
            selected: List<int>.of(_selected),
            cursor: _cursor,
            error: widget.error,
            centers: List<Offset>.generate(9, _centerOf),
            dotRadius: widget.size * 0.045,
          ),
        ),
      ),
    );
  }
}

class _PatternPainter extends CustomPainter {
  _PatternPainter({
    required this.selected,
    required this.cursor,
    required this.error,
    required this.centers,
    required this.dotRadius,
  });

  final List<int> selected;
  final Offset? cursor;
  final bool error;
  final List<Offset> centers;
  final double dotRadius;

  @override
  void paint(Canvas canvas, Size size) {
    final active = error ? OrbitColors.redInk : OrbitColors.aquaInk;
    final idle = OrbitColors.ink.withValues(alpha: 0.16);

    // Idle dots and their rings.
    for (var i = 0; i < 9; i++) {
      final c = centers[i];
      final on = selected.contains(i);
      canvas.drawCircle(
        c,
        dotRadius + (on ? 4 : 0),
        Paint()..color = on ? active.withValues(alpha: 0.16) : idle.withValues(alpha: 0.08),
      );
      canvas.drawCircle(
        c,
        dotRadius,
        Paint()..color = on ? active : idle,
      );
    }

    if (selected.isEmpty) return;

    // Trace.
    final paint = Paint()
      ..color = active
      ..strokeWidth = 3.4
      ..strokeCap = StrokeCap.round
      ..style = PaintingStyle.stroke;
    final pts = selected.map((i) => centers[i]).toList();
    for (var i = 0; i < pts.length - 1; i++) {
      canvas.drawLine(pts[i], pts[i + 1], paint);
    }
    if (cursor != null) {
      canvas.drawLine(pts.last, cursor!, paint);
    }
  }

  @override
  bool shouldRepaint(_PatternPainter old) =>
      old.selected.length != selected.length ||
      old.error != error ||
      old.cursor != cursor;
}

/// Turns a pattern into the secret string handed to [ApiVault].
String patternSecret(List<int> pattern) => pattern.join('-');

/// Asks for a pattern and returns it, or null when cancelled.
///
/// When [confirm] is true the pattern must be drawn twice to be accepted.
Future<List<int>?> askPattern(
  BuildContext context, {
  required String title,
  String? subtitle,
  bool confirm = false,
}) {
  return showDialog<List<int>>(
    context: context,
    barrierDismissible: false,
    builder: (_) => _PatternDialog(
      title: title,
      subtitle: subtitle,
      confirm: confirm,
    ),
  );
}

class _PatternDialog extends StatefulWidget {
  const _PatternDialog({
    required this.title,
    required this.subtitle,
    required this.confirm,
  });

  final String title;
  final String? subtitle;
  final bool confirm;

  @override
  State<_PatternDialog> createState() => _PatternDialogState();
}

class _PatternDialogState extends State<_PatternDialog> {
  final _lockKey = GlobalKey<PatternLockState>();
  List<int>? _first;
  String? _hint;
  bool _error = false;

  void _onPattern(List<int> pattern) {
    if (!widget.confirm || _first == null) {
      if (!widget.confirm) {
        Navigator.of(context).pop(pattern);
        return;
      }
      setState(() {
        _first = pattern;
        _hint = '再画一次以确认';
        _error = false;
      });
      _lockKey.currentState?.reset();
      return;
    }

    if (_first!.toString() == pattern.toString()) {
      Navigator.of(context).pop(pattern);
    } else {
      setState(() {
        _first = null;
        _error = true;
        _hint = '两次手势不一致，请重新设置';
      });
      _lockKey.currentState?.reset();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      backgroundColor: Colors.transparent,
      insetPadding: const EdgeInsets.symmetric(horizontal: 28),
      child: GlassPanel(
        padding: const EdgeInsets.all(22),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(widget.title, style: OrbitText.style(16, weight: FontWeight.w800)),
            if (widget.subtitle != null) ...[
              const SizedBox(height: 6),
              Text(
                widget.subtitle!,
                textAlign: TextAlign.center,
                style: OrbitText.style(10.5, color: OrbitColors.dim, height: 1.5),
              ),
            ],
            const SizedBox(height: 14),
            PatternLock(
              key: _lockKey,
              size: 236,
              error: _error,
              onCompleted: _onPattern,
            ),
            const SizedBox(height: 10),
            Text(
              _hint ?? '连接至少 4 个点，抬手即完成',
              style: OrbitText.style(
                10.5,
                color: _error ? OrbitColors.redInk : OrbitColors.mute,
              ),
            ),
            const SizedBox(height: 12),
            GestureDetector(
              onTap: () => Navigator.of(context).pop(),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 14),
                child: Text(
                  '取消',
                  style: OrbitText.style(12, color: OrbitColors.dim),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A small preview of a stored pattern, used in settings copy.
class PatternHint extends StatelessWidget {
  const PatternHint({super.key, this.size = 22});

  final double size;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(
        painter: _PatternPainter(
          selected: const [0, 4, 8],
          cursor: null,
          error: false,
          centers: List<Offset>.generate(
            9,
            (i) => Offset(size * 0.16 + (i % 3) * (size * 0.68 / 2),
                size * 0.16 + (i ~/ 3) * (size * 0.68 / 2)),
          ),
          dotRadius: math.max(1.6, size * 0.045),
        ),
      ),
    );
  }
}
