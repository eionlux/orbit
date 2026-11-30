import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:orbit/app_state.dart';
import 'package:orbit/core/theme.dart';
import 'package:orbit/features/settings/settings_page.dart';

void main() {
  testWidgets('settings page fits the 540x940 window', (tester) async {
    await tester.binding.setSurfaceSize(const Size(540, 940));
    final state = OrbitState();

    await tester.pumpWidget(
      MaterialApp(
        theme: buildOrbitTheme(),
        home: OrbitScope(state: state, child: const SettingsPage()),
      ),
    );
    await tester.pump(const Duration(milliseconds: 200));

    expect(tester.takeException(), isNull);
    expect(find.text('设置'), findsOneWidget);

    await tester.dragUntilVisible(
      find.text('网络代理').first,
      find.byType(ListView).first,
      const Offset(0, -260),
    );
    await tester.pump(const Duration(milliseconds: 120));
    expect(tester.takeException(), isNull);
    expect(find.text('网络代理'), findsWidgets);

    await tester.pumpWidget(const SizedBox.shrink());
    state.dispose();
    await tester.binding.setSurfaceSize(null);
  });
}
