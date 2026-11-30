import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:orbit/core/glass.dart';
import 'package:orbit/core/theme.dart';
import 'package:orbit/ui/glass/liquid_glass.dart';

void main() {
  testWidgets('LiquidGlassHost captures panes in compositing', (tester) async {
    await tester.binding.setSurfaceSize(const Size(420, 520));

    await tester.pumpWidget(
      MaterialApp(
        theme: buildOrbitTheme(),
        home: LiquidGlassScope(
          enabled: true,
          child: LiquidGlassHost(
            enabled: true,
            child: Stack(
              children: [
                const Positioned.fill(
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        colors: [Color(0xFF071626), Color(0xFF17395E)],
                      ),
                    ),
                  ),
                ),
                Center(
                  child: LiquidGlass(
                    style: OrbitGlass.panel(),
                    borderRadius: BorderRadius.circular(28),
                    child: const SizedBox(width: 220, height: 150),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    await tester.pump(const Duration(milliseconds: 200));

    expect(tester.takeException(), isNull);
    expect(LiquidGlassHost.debugCaptures, greaterThan(0));
    expect(LiquidGlassHost.debugLastCapture?.panes, isNotEmpty);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.binding.setSurfaceSize(null);
  });
}
