import 'package:flutter_test/flutter_test.dart';
import 'package:orbit/core/format.dart';

void main() {
  group('Fmt', () {
    test('formats prices with grouping and precision', () {
      expect(Fmt.price(1234567.891, decimals: 2), '1,234,567.89');
      expect(Fmt.price(0.00001234, decimals: 8), '0.00001234');
    });

    test('formats percentages with sign', () {
      expect(Fmt.pct(3.14159), '+3.14%');
      expect(Fmt.pct(-2.5), '-2.50%');
      expect(Fmt.pct(0), '0.00%');
    });

    test('compacts large volumes', () {
      expect(Fmt.compact(1234567890), '1.23B');
      expect(Fmt.compact(5400000), '5.40M');
    });

    test('rounds to exchange step sizes', () {
      expect(Fmt.roundToStep(64231.337, '0.1'), closeTo(64231.3, 0.0001));
      expect(Fmt.floorToStep(1.2399, '0.01'), closeTo(1.23, 0.0001));
      expect(Fmt.decimalsOfStep('0.0001'), 4);
    });
  });
}
