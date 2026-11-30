import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:orbit/app_state.dart';
import 'package:orbit/core/theme.dart';
import 'package:orbit/features/positions/positions_page.dart';

void main() {
  testWidgets('positions page shows bind prompt without credentials',
      (tester) async {
    await tester.binding.setSurfaceSize(const Size(540, 940));
    final state = OrbitState();

    await tester.pumpWidget(
      MaterialApp(
        theme: buildOrbitTheme(),
        home: OrbitScope(state: state, child: const PositionsPage()),
      ),
    );
    await tester.pump(const Duration(milliseconds: 200));

    expect(tester.takeException(), isNull);
    expect(find.text('持仓'), findsOneWidget);
    expect(find.text('绑定 API 密钥后查看持仓'), findsOneWidget);

    await tester.pumpWidget(const SizedBox.shrink());
    state.dispose();
    await tester.binding.setSurfaceSize(null);
  });
}