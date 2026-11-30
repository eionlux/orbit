import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../ui/glass/liquid_glass.dart';
import 'theme.dart';

/// Orbit's tuning of the vendored Liquid Glass renderer. All of these are
/// material parameters; the capture/atlas pipeline stays untouched.
abstract final class OrbitGlass {
  static LiquidGlassStyle panel({Color? tint}) => LiquidGlassStyle(
        tint: tint ?? const Color(0x12FFFFFF),
        contrast: -0.25,
        blur: 0,
        haze: 0.62,
        hazeBlur: 17,
        refraction: 26,
        bevel: 18,
        saturation: 1.55,
        brightness: 1.06,
        rim: 0.42,
        rimWidth: 1.15,
        endShade: 0.025,
        dispersion: 1.8,
        rimBlur: 0.8,
        hairline: 0.22,
      );

  static LiquidGlassStyle chip({Color? tint}) => LiquidGlassStyle(
        tint: tint ?? const Color(0x0BFFFFFF),
        contrast: -0.2,
        blur: 0,
        haze: 0.5,
        hazeBlur: 12,
        refraction: 13,
        bevel: 10,
        saturation: 1.4,
        brightness: 1.02,
        rim: 0.3,
        rimWidth: 1.05,
        dispersion: 1.1,
        hairline: 0.18,
      );

  static LiquidGlassStyle field({Color? tint}) => LiquidGlassStyle(
        tint: tint ?? const Color(0x0DFFFFFF),
        contrast: -0.15,
        blur: 0,
        haze: 0.45,
        hazeBlur: 10,
        refraction: 10,
        bevel: 9,
        saturation: 1.3,
        brightness: 1.02,
        rim: 0.24,
        rimWidth: 1,
        hairline: 0.16,
      );

  static LiquidGlassStyle roundButton({Color? tint}) => LiquidGlassStyle(
        tint: tint ?? const Color(0x12FFFFFF),
        contrast: -0.25,
        blur: 0,
        haze: 0.55,
        hazeBlur: 12,
        refraction: 17,
        bevel: 13,
        saturation: 1.4,
        brightness: 1.03,
        rim: 0.4,
        rimWidth: 1.1,
        dispersion: 1.4,
        hairline: 0.2,
      );
}

/// The core card: a flat white sheet with square corners.
///
/// Every surface used to be liquid glass. The dock is now the only pane left
/// on the capture atlas, so cards read as paper laid on the aurora — and the
/// whole raster cost of the shader lives in one place instead of forty.
class GlassPanel extends StatelessWidget {
  const GlassPanel({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.radius = 0,
    this.blur = 22,
    this.fillOpacity = 0.075,
    this.borderOpacity = 0.13,
    this.glowColor,
    this.onTap,
    this.margin,
    this.clip = true,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final EdgeInsetsGeometry? margin;

  /// Kept for call sites only; paper cards are always square.
  final double radius;
  final double blur;
  final double fillOpacity;
  final double borderOpacity;
  final Color? glowColor;
  final VoidCallback? onTap;
  final bool clip;

  @override
  Widget build(BuildContext context) {
    final shadows = [
      BoxShadow(
        color: Colors.black.withValues(alpha: 0.06),
        blurRadius: 14,
        offset: const Offset(0, 5),
      ),
      if (glowColor != null)
        BoxShadow(
          color: glowColor!.withValues(alpha: 0.10),
          blurRadius: 26,
          spreadRadius: -10,
          offset: const Offset(0, 8),
        ),
    ];

    Widget surface = DecoratedBox(
      decoration: BoxDecoration(
        color: OrbitColors.paper,
        border: Border(
          bottom: BorderSide(color: OrbitColors.paperLine, width: 0.5),
        ),
        boxShadow: shadows,
      ),
      child: Padding(
        padding: padding,
        child: DefaultTextStyle.merge(
          style: TextStyle(color: OrbitColors.ink),
          child: IconTheme.merge(
            data: IconThemeData(color: OrbitColors.ink),
            child: clip
                ? ClipRect(clipBehavior: Clip.hardEdge, child: child)
                : child,
          ),
        ),
      ),
    );

    if (margin != null) {
      surface = Padding(padding: margin!, child: surface);
    }
    if (onTap != null) {
      surface = Pressable(onTap: onTap!, child: surface);
    }
    return surface;
  }
}

/// Scale-and-dim press feedback that keeps the liquid feel.
class Pressable extends StatefulWidget {
  const Pressable({
    super.key,
    required this.child,
    this.onTap,
    this.scale = 0.982,
    this.haptic = true,
  });

  final Widget child;
  final VoidCallback? onTap;
  final double scale;
  final bool haptic;

  @override
  State<Pressable> createState() => _PressableState();
}

class _PressableState extends State<Pressable> {
  bool _down = false;

  void _set(bool down) {
    if (_down == down) return;
    setState(() => _down = down);
  }

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: widget.onTap == null ? null : (_) => _set(true),
      onTapUp: widget.onTap == null
          ? null
          : (_) {
              _set(false);
              if (widget.haptic) HapticFeedback.selectionClick();
              widget.onTap?.call();
            },
      onTapCancel: widget.onTap == null ? null : () => _set(false),
      child: AnimatedScale(
        scale: _down ? widget.scale : 1,
        duration: const Duration(milliseconds: 160),
        curve: Curves.easeOutCubic,
        child: AnimatedOpacity(
          opacity: _down ? 0.86 : 1,
          duration: const Duration(milliseconds: 160),
          child: widget.child,
        ),
      ),
    );
  }
}

class GlassIconButton extends StatelessWidget {
  const GlassIconButton({
    super.key,
    required this.icon,
    this.onTap,
    this.size = 40,
    this.color,
    this.badge,
  });

  final IconData icon;
  final VoidCallback? onTap;
  final double size;
  final Color? color;
  final Widget? badge;

  @override
  Widget build(BuildContext context) {
    return Pressable(
      onTap: onTap,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: OrbitColors.paper,
          border: Border(
            bottom: BorderSide(color: OrbitColors.paperLine, width: 0.5),
          ),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.08),
              blurRadius: 12,
              offset: const Offset(0, 4),
            ),
          ],
        ),
        child: SizedBox(
          width: size,
          height: size,
          child: Stack(
            alignment: Alignment.center,
            children: [
              Icon(icon, size: size * 0.48, color: color ?? OrbitColors.ink),
              if (badge != null)
                Positioned(top: size * 0.16, right: size * 0.16, child: badge!),
            ],
          ),
        ),
      ),
    );
  }
}

class GlassChip extends StatelessWidget {
  const GlassChip({
    super.key,
    required this.label,
    this.color,
    this.icon,
    this.active = false,
    this.onTap,
    this.padding = const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
    this.fontSize = 11.5,
    this.radius = 999,
  });

  final String label;
  final Color? color;
  final IconData? icon;
  final bool active;
  final VoidCallback? onTap;
  final EdgeInsets padding;
  final double fontSize;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final c = OrbitColors.onPaper(color ?? OrbitColors.aquaInk);
    final content = DecoratedBox(
      decoration: BoxDecoration(
        color: OrbitColors.paper,
        border: Border.all(
          color: active ? c.withValues(alpha: 0.55) : OrbitColors.paperLine,
          width: active ? 1 : 0.5,
        ),
      ),
      child: Padding(
        padding: padding,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (icon != null) ...[
              Icon(icon, size: fontSize + 1, color: active ? c : OrbitColors.inkDim),
              const SizedBox(width: 4),
            ],
            Text(
              label,
              style: OrbitText.style(
                fontSize,
                weight: FontWeight.w600,
                color: active ? c : OrbitColors.inkDim,
                letterSpacing: 0.1,
              ),
            ),
          ],
        ),
      ),
    );
    if (onTap == null) return content;
    return Pressable(onTap: onTap, child: content);
  }
}

class StatusDot extends StatelessWidget {
  const StatusDot({
    super.key,
    this.color,
    this.size = 6,
    this.glow = true,
  });

  final Color? color;
  final double size;
  final bool glow;

  @override
  Widget build(BuildContext context) {
    final c = color ?? OrbitColors.greenInk;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: c,
        boxShadow: glow
            ? [
                BoxShadow(
                  color: c.withValues(alpha: 0.6),
                  blurRadius: 8,
                  spreadRadius: 1,
                ),
              ]
            : null,
      ),
    );
  }
}

class OrbitLogo extends StatelessWidget {
  const OrbitLogo({super.key, this.size = 34, this.glow = true});

  final double size;
  final bool glow;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(painter: _OrbitLogoPainter(size: size, glow: glow)),
    );
  }
}

class _OrbitLogoPainter extends CustomPainter {
  _OrbitLogoPainter({required this.size, required this.glow});

  final double size;
  final bool glow;

  @override
  void paint(Canvas canvas, Size canvasSize) {
    final center = Offset(canvasSize.width / 2, canvasSize.height / 2);
    final r = canvasSize.width;

    if (glow) {
      final glowPaint = Paint()
        ..shader = RadialGradient(
          colors: [
            OrbitColors.aquaInk.withValues(alpha: 0.28),
            Colors.transparent,
          ],
        ).createShader(Rect.fromCircle(center: center, radius: r / 2));
      canvas.drawCircle(center, r / 2, glowPaint);
    }

    canvas.save();
    canvas.translate(center.dx, center.dy);
    canvas.rotate(-0.42);

    final orbitRect = Rect.fromCenter(
      center: Offset.zero,
      width: r * 0.98,
      height: r * 0.42,
    );
    final orbitPaint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = math.max(1.0, r * 0.045)
      ..shader = SweepGradient(
        colors: [
          OrbitColors.aquaInk,
          OrbitColors.violetInk,
          OrbitColors.aquaInk,
        ],
        stops: const [0, 0.55, 0],
      ).createShader(orbitRect);
    canvas.drawOval(orbitRect, orbitPaint);

    final moon = Paint()
      ..shader = LinearGradient(
        colors: [OrbitColors.aquaInk, OrbitColors.violetInk],
      ).createShader(Rect.fromCircle(
        center: Offset(r * 0.47, 0),
        radius: r * 0.06,
      ));
    canvas.drawCircle(Offset(r * 0.47, 0), r * 0.055, moon);
    canvas.restore();

    final sphereRect = Rect.fromCircle(center: center, radius: r * 0.31);
    final spherePaint = Paint()
      ..shader = const RadialGradient(
        center: Alignment(-0.35, -0.45),
        radius: 0.95,
        colors: [
          Color(0xFFC9FCFF),
          Color(0xFF7BEFFF),
          Color(0xFF7C6BFF),
          Color(0xFF2B2170),
        ],
        stops: [0.0, 0.28, 0.72, 1.0],
      ).createShader(sphereRect);
    canvas.drawCircle(center, r * 0.31, spherePaint);

    // Specular dot on the sphere.
    canvas.drawCircle(
      Offset(center.dx - r * 0.11, center.dy - r * 0.13),
      r * 0.055,
      Paint()..color = Colors.white.withValues(alpha: 0.65),
    );
  }

  @override
  bool shouldRepaint(covariant _OrbitLogoPainter oldDelegate) => false;
}

class CoinAvatar extends StatelessWidget {
  const CoinAvatar({super.key, required this.symbol, this.size = 36});

  final String symbol;
  final double size;

  static const _brand = <String, Color>{
    'BTC': Color(0xFFF7931A),
    'ETH': Color(0xFF627EEA),
    'SOL': Color(0xFF9945FF),
    'BNB': Color(0xFFF3BA2F),
    'XRP': Color(0xFF23A4DC),
    'DOGE': Color(0xFFC3A747),
    'ADA': Color(0xFF2A76E0),
    'AVAX': Color(0xFFE84142),
    'DOT': Color(0xFFE6007A),
    'TRX': Color(0xFFFF3C3C),
    'LTC': Color(0xFF9DA8B8),
    'TON': Color(0xFF0098EA),
    'SUI': Color(0xFF4DA2FF),
    'APT': Color(0xFF1FC4A6),
    'ARB': Color(0xFF28A0F0),
    'OP': Color(0xFFFF0420),
    'PEPE': Color(0xFF4C9F38),
    'SHIB': Color(0xFFF00500),
    'USDT': Color(0xFF26A17B),
    'USDC': Color(0xFF2775CA),
    'OKB': Color(0xFF3B7BFF),
    'LINK': Color(0xFF2A5ADA),
    'MATIC': Color(0xFF7B3FE4),
    'POL': Color(0xFF7B3FE4),
    'UNI': Color(0xFFFF007A),
    'NEAR': Color(0xFF00C1DE),
  };

  Color get _base {
    final s = symbol.toUpperCase();
    if (_brand.containsKey(s)) return _brand[s]!;
    var hash = 0;
    for (final unit in s.codeUnits) {
      hash = (hash * 31 + unit) & 0x7FFFFFFF;
    }
    final hue = (hash % 360).toDouble();
    return HSLColor.fromAHSL(1, hue, 0.62, 0.55).toColor();
  }

  @override
  Widget build(BuildContext context) {
    final color = _base;
    final initials = symbol.length <= 3 ? symbol : symbol.substring(0, 2);
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            Color.lerp(color, Colors.white, 0.28)!,
            color,
            Color.lerp(color, Colors.black, 0.28)!,
          ],
        ),
        border: Border.all(color: Colors.white.withValues(alpha: 0.18)),
        boxShadow: [
          BoxShadow(
            color: color.withValues(alpha: 0.24),
            blurRadius: 12,
            spreadRadius: -2,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      child: Stack(
        alignment: Alignment.center,
        children: [
          Positioned(
            top: size * 0.1,
            left: size * 0.18,
            child: Container(
              width: size * 0.32,
              height: size * 0.16,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(size),
                gradient: LinearGradient(
                  colors: [
                    Colors.white.withValues(alpha: 0.30),
                    Colors.transparent,
                  ],
                ),
              ),
            ),
          ),
          Text(
            initials.toUpperCase(),
            style: OrbitText.style(
              size * 0.30,
              weight: FontWeight.w800,
              color: Colors.white,
              letterSpacing: -0.2,
            ),
          ),
        ],
      ),
    );
  }
}

/// Sliding glass segmented control.
class GlassSegmented extends StatelessWidget {
  const GlassSegmented({
    super.key,
    required this.labels,
    required this.index,
    required this.onChanged,
    this.height = 42,
    this.activeColor,
    this.fontSize = 13,
  });

  final List<String> labels;
  final int index;
  final ValueChanged<int> onChanged;
  final double height;
  final Color? activeColor;
  final double fontSize;

  @override
  Widget build(BuildContext context) {
    final active = OrbitColors.onPaper(activeColor ?? OrbitColors.aquaInk);
    return LayoutBuilder(
      builder: (context, constraints) {
        final width = constraints.maxWidth;
        final seg = (width - 8) / labels.length;
        return DecoratedBox(
          decoration: BoxDecoration(color: OrbitColors.paper),
          child: SizedBox(
            height: height,
            child: Padding(
              padding: const EdgeInsets.all(4),
              child: Stack(
                children: [
                  AnimatedPositioned(
                    duration: const Duration(milliseconds: 260),
                    curve: Curves.easeOutCubic,
                    left: seg * index,
                    top: 0,
                    bottom: 0,
                    width: seg,
                    child: Container(
                      decoration: BoxDecoration(
                        color: active.withValues(alpha: 0.12),
                        border: Border.all(
                          color: active.withValues(alpha: 0.45),
                          width: 1,
                        ),
                      ),
                    ),
                  ),
                  Row(
                    children: List.generate(labels.length, (i) {
                      final selected = i == index;
                      return Expanded(
                        child: GestureDetector(
                          behavior: HitTestBehavior.opaque,
                          onTap: () {
                            if (i == index) return;
                            HapticFeedback.selectionClick();
                            onChanged(i);
                          },
                          child: Center(
                            child: Text(
                              labels[i],
                              style: OrbitText.style(
                                fontSize,
                                weight: selected ? FontWeight.w600 : FontWeight.w500,
                                color: selected ? active : OrbitColors.inkDim,
                                letterSpacing: 0.2,
                              ),
                            ),
                          ),
                        ),
                      );
                    }),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

class GlassField extends StatelessWidget {
  const GlassField({
    super.key,
    required this.controller,
    this.label,
    this.hint,
    this.suffix,
    this.obscure = false,
    this.keyboardType,
    this.textAlign = TextAlign.start,
    this.trailing,
    this.onChanged,
    this.focusNode,
    this.height = 50,
    this.enabled = true,
    this.styleSize = 15,
    this.maxLines = 1,
    this.radius = 14,
  });

  final TextEditingController controller;
  final String? label;
  final String? hint;
  final String? suffix;
  final bool obscure;
  final TextInputType? keyboardType;
  final TextAlign textAlign;
  final Widget? trailing;
  final ValueChanged<String>? onChanged;
  final FocusNode? focusNode;
  final double height;
  final bool enabled;
  final double styleSize;
  final int maxLines;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final field = DecoratedBox(
      decoration: BoxDecoration(
        color: enabled ? OrbitColors.paper : OrbitColors.paperSoft,
        border: Border.all(color: OrbitColors.ink.withValues(alpha: 0.12), width: 1),
      ),
      child: SizedBox(
        height: maxLines > 1 ? null : height,
        child: Padding(
          padding: EdgeInsets.symmetric(
            horizontal: 12,
            vertical: maxLines > 1 ? 10 : 0,
          ),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  controller: controller,
                  focusNode: focusNode,
                  obscureText: obscure,
                  enabled: enabled,
                  maxLines: maxLines,
                  keyboardType: keyboardType,
                  textAlign: textAlign,
                  onChanged: onChanged,
                  cursorColor: OrbitColors.aquaInk,
                  style: OrbitText.style(
                    styleSize,
                    weight: FontWeight.w600,
                    color: enabled ? OrbitColors.ink : OrbitColors.inkMute,
                    tabular: true,
                  ),
                  decoration: InputDecoration(
                    isDense: true,
                    border: InputBorder.none,
                    hintText: hint,
                    hintStyle: OrbitText.style(
                      13,
                      color: OrbitColors.inkMute.withValues(alpha: 0.85),
                    ),
                    contentPadding: const EdgeInsets.symmetric(vertical: 12),
                  ),
                ),
              ),
              if (suffix != null)
                Padding(
                  padding: const EdgeInsets.only(left: 6),
                  child: Text(
                    suffix!,
                    style: OrbitText.style(
                      11.5,
                      weight: FontWeight.w600,
                      color: OrbitColors.inkDim,
                    ),
                  ),
                ),
              if (trailing != null) ...[
                const SizedBox(width: 6),
                trailing!,
              ],
            ],
          ),
        ),
      ),
    );

    if (label == null) return field;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label!, style: OrbitText.style(11, color: OrbitColors.inkDim, letterSpacing: 0.3)),
        const SizedBox(height: 7),
        field,
      ],
    );
  }
}

class GlassButton extends StatefulWidget {
  const GlassButton({
    super.key,
    required this.label,
    this.onTap,
    this.gradient,
    this.textColor,
    this.height = 52,
    this.icon,
    this.fontSize = 15,
    this.enabled = true,
    this.glow = true,
    this.expanded = true,
    this.trailing,
    this.radius,
  });

  final String label;
  final VoidCallback? onTap;
  final Gradient? gradient;
  final Color? textColor;
  final double height;
  final IconData? icon;
  final double fontSize;
  final bool enabled;
  final bool glow;
  final bool expanded;
  final Widget? trailing;
  final double? radius;

  @override
  State<GlassButton> createState() => _GlassButtonState();
}

class _GlassButtonState extends State<GlassButton> {
  bool _down = false;

  @override
  Widget build(BuildContext context) {
    final enabled = widget.enabled && widget.onTap != null;
    final gradient = widget.gradient ?? OrbitGrad.accent;
    final fg = widget.textColor ??
        (OrbitColors.isNight ? const Color(0xFF041018) : Colors.white);
    final content = AnimatedOpacity(
      opacity: enabled ? 1 : 0.36,
      duration: const Duration(milliseconds: 180),
      child: Container(
        height: widget.height,
        padding: const EdgeInsets.symmetric(horizontal: 20),
        decoration: BoxDecoration(
          gradient: gradient,
          boxShadow: widget.glow && enabled
              ? [
                  BoxShadow(
                    color: _firstColor.withValues(alpha: 0.30),
                    blurRadius: 22,
                    spreadRadius: -6,
                    offset: const Offset(0, 10),
                  ),
                ]
              : null,
        ),
        child: Row(
          mainAxisSize: widget.expanded ? MainAxisSize.max : MainAxisSize.min,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            if (widget.icon != null) ...[
              Icon(widget.icon, size: widget.fontSize + 3, color: fg),
              const SizedBox(width: 8),
            ],
            Text(
              widget.label,
              style: OrbitText.style(
                widget.fontSize,
                weight: FontWeight.w700,
                color: fg,
                letterSpacing: 0.2,
              ),
            ),
            if (widget.trailing != null) ...[
              const SizedBox(width: 8),
              widget.trailing!,
            ],
          ],
        ),
      ),
    );

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: enabled ? (_) => setState(() => _down = true) : null,
      onTapUp: enabled
          ? (_) {
              setState(() => _down = false);
              HapticFeedback.lightImpact();
              widget.onTap?.call();
            }
          : null,
      onTapCancel: enabled ? () => setState(() => _down = false) : null,
      child: AnimatedScale(
        scale: _down ? 0.975 : 1,
        duration: const Duration(milliseconds: 150),
        curve: Curves.easeOutCubic,
        child: content,
      ),
    );
  }

  Color get _firstColor {
    final g = widget.gradient ?? OrbitGrad.accent;
    if (g is LinearGradient && g.colors.isNotEmpty) return g.colors.first;
    return OrbitColors.aquaInk;
  }
}

class GlassSwitch extends StatelessWidget {
  const GlassSwitch({
    super.key,
    required this.value,
    required this.onChanged,
    this.activeColor,
  });

  final bool value;
  final ValueChanged<bool> onChanged;
  final Color? activeColor;

  @override
  Widget build(BuildContext context) {
    final on = OrbitColors.onPaper(activeColor ?? OrbitColors.aquaInk);
    return GestureDetector(
      onTap: () {
        HapticFeedback.selectionClick();
        onChanged(!value);
      },
      child: Container(
        width: 46,
        height: 27,
        decoration: BoxDecoration(
          color: value
              ? on
              : (OrbitColors.isNight
                  ? const Color(0xFF2A2F3A)
                  : const Color(0xFFE8ECF3)),
          border: Border.all(
            color: value
                ? on
                : (OrbitColors.isNight
                    ? const Color(0xFF3A4150)
                    : const Color(0xFFC1C9D6)),
            width: 1,
          ),
        ),
        child: Padding(
          padding: const EdgeInsets.all(3),
          child: AnimatedAlign(
            duration: const Duration(milliseconds: 220),
            curve: Curves.easeOutCubic,
            alignment: value ? Alignment.centerRight : Alignment.centerLeft,
            child: Container(
              width: 21,
              height: 21,
              decoration: BoxDecoration(
                color: Colors.white,
                border: Border.all(
                  color: value
                      ? Colors.white
                      : (OrbitColors.isNight
                          ? const Color(0xFF3A4150)
                          : const Color(0xFFC1C9D6)),
                  width: 0.8,
                ),
                boxShadow: [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.18),
                    blurRadius: 5,
                    offset: const Offset(0, 2),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class SectionHeader extends StatelessWidget {
  const SectionHeader({
    super.key,
    required this.title,
    this.trailing,
    this.padding = const EdgeInsets.fromLTRB(16, 0, 16, 10),
  });

  final String title;
  final Widget? trailing;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: padding,
      child: Row(
        children: [
          Container(
            width: 3,
            height: 13,
            decoration: BoxDecoration(
              gradient: OrbitGrad.accent,
              borderRadius: BorderRadius.circular(3),
              boxShadow: [
                BoxShadow(
                  color: OrbitColors.aquaInk.withValues(alpha: 0.4),
                  blurRadius: 8,
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Text(title, style: OrbitText.section),
          const Spacer(),
          ?trailing,
        ],
      ),
    );
  }
}

class OrbitLoader extends StatefulWidget {
  const OrbitLoader({super.key, this.size = 38, this.label});

  final double size;
  final String? label;

  @override
  State<OrbitLoader> createState() => _OrbitLoaderState();
}

class _OrbitLoaderState extends State<OrbitLoader>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1400),
  )..repeat();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        SizedBox(
          width: widget.size,
          height: widget.size,
          child: AnimatedBuilder(
            animation: _c,
            builder: (context, _) => CustomPaint(
              painter: _LoaderPainter(_c.value),
            ),
          ),
        ),
        if (widget.label != null) ...[
          const SizedBox(height: 14),
          Text(
            widget.label!,
            style: OrbitText.style(12, color: OrbitColors.dim, letterSpacing: 0.6),
          ),
        ],
      ],
    );
  }
}

class _LoaderPainter extends CustomPainter {
  _LoaderPainter(this.t);

  final double t;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final r = size.width / 2 - 3;
    final track = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2
      ..color = OrbitColors.line;
    canvas.drawCircle(center, r, track);

    for (var i = 0; i < 3; i++) {
      final phase = (t + i / 3) % 1;
      final paint = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.6
        ..color = Color.lerp(OrbitColors.aquaInk, OrbitColors.violetInk, i / 2)!
            .withValues(alpha: 0.75 - phase * 0.6);
      canvas.save();
      canvas.translate(center.dx, center.dy);
      canvas.rotate(t * math.pi * 2 + i * 2.1);
      canvas.drawArc(
        Rect.fromCircle(center: Offset.zero, radius: r - i * 4.2),
        0,
        math.pi * 0.55,
        false,
        paint,
      );
      canvas.restore();
    }

    canvas.drawCircle(
      center,
      2.4,
      Paint()
        ..color = OrbitColors.aquaInk.withValues(alpha: 0.8)
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 3),
    );
  }

  @override
  bool shouldRepaint(covariant _LoaderPainter oldDelegate) => oldDelegate.t != t;
}

/// Bottom sheet with a glass surface.
Future<T?> showOrbitSheet<T>(
  BuildContext context, {
  required WidgetBuilder builder,
  bool dismissible = true,
  double maxHeight = 0.88,
}) {
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    isDismissible: dismissible,
    enableDrag: dismissible,
    backgroundColor: Colors.transparent,
    barrierColor: Colors.black.withValues(alpha: 0.55),
    builder: (ctx) {
      return Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(ctx).bottom),
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(ctx).height * maxHeight,
          ),
          child: GlassPanel(
            radius: 28,
            blur: 30,
            fillOpacity: 0.09,
            borderOpacity: 0.16,
            padding: const EdgeInsets.fromLTRB(20, 10, 20, 20),
            child: SafeArea(
              top: false,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 38,
                    height: 3,
                    margin: const EdgeInsets.only(bottom: 14),
                    color: OrbitColors.ink.withValues(alpha: 0.22),
                  ),
                  Flexible(child: builder(ctx)),
                ],
              ),
            ),
          ),
        ),
      );
    },
  );
}

class OrbitToast {
  const OrbitToast._();

  static void show(BuildContext context, String message, {bool error = false}) {
    final messenger = ScaffoldMessenger.of(context);
    messenger.hideCurrentSnackBar();
    messenger.showSnackBar(
      SnackBar(
        duration: const Duration(milliseconds: 2600),
        content: Row(
          children: [
            Icon(
              error ? Icons.error_outline_rounded : Icons.check_circle_outline_rounded,
              size: 18,
              color: error ? OrbitColors.redInk : OrbitColors.greenInk,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                message,
                style: OrbitText.style(12.5, height: 1.35),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class KeyValueRow extends StatelessWidget {
  const KeyValueRow({
    super.key,
    required this.label,
    required this.value,
    this.valueColor,
    this.valueSize = 13,
    this.padding = const EdgeInsets.symmetric(vertical: 5),
  });

  final String label;
  final String value;
  final Color? valueColor;
  final double valueSize;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: padding,
      child: Row(
        children: [
          Expanded(
            child: Text(
              label,
              style: OrbitText.style(11.5, color: OrbitColors.dim, height: 1.3),
            ),
          ),
          Text(
            value,
            style: OrbitText.style(
              valueSize,
              weight: FontWeight.w600,
              color: valueColor ?? OrbitColors.ink,
              tabular: true,
            ),
          ),
        ],
      ),
    );
  }
}

class GlowBadge extends StatelessWidget {
  const GlowBadge({
    super.key,
    required this.label,
    this.color,
    this.fontSize = 9.5,
  });

  final String label;
  final Color? color;
  final double fontSize;

  @override
  Widget build(BuildContext context) {
    final c = OrbitColors.onPaper(color ?? OrbitColors.aquaInk);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2.5),
      decoration: BoxDecoration(
        color: c.withValues(alpha: 0.10),
        border: Border.all(color: c.withValues(alpha: 0.34), width: 0.7),
      ),
      child: Text(
        label,
        style: OrbitText.style(
          fontSize,
          weight: FontWeight.w700,
          color: c,
          letterSpacing: 0.5,
        ),
      ),
    );
  }
}
