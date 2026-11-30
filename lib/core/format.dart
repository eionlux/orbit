import 'dart:math' as math;

import 'package:intl/intl.dart';

/// Number / time formatting used across the terminal.
class Fmt {
  const Fmt._();

  static String price(double v, {int? decimals}) {
    if (!v.isFinite) return '--';
    final d = decimals ?? decimalsForPrice(v);
    final pattern = d <= 0 ? '#,##0' : '#,##0.${'0' * d}';
    return NumberFormat(pattern, 'en_US').format(v);
  }

  static int decimalsForPrice(double v) {
    final a = v.abs();
    if (a == 0) return 2;
    if (a >= 100000) return 1;
    if (a >= 1000) return 2;
    if (a >= 1) return 4;
    if (a >= 0.01) return 6;
    return 8;
  }

  static String amount(double v, {int maxDecimals = 6}) {
    if (!v.isFinite) return '--';
    final a = v.abs();
    if (a >= 1e9) return compact(v);
    var s = v.toStringAsFixed(maxDecimals);
    if (s.contains('.')) {
      s = s.replaceAll(RegExp(r'0+$'), '');
      s = s.replaceAll(RegExp(r'\.$'), '');
    }
    return s;
  }

  static String compact(double v) {
    if (!v.isFinite) return '--';
    final a = v.abs();
    final sign = v < 0 ? '-' : '';
    if (a >= 1e12) return '$sign${(a / 1e12).toStringAsFixed(2)}T';
    if (a >= 1e9) return '$sign${(a / 1e9).toStringAsFixed(2)}B';
    if (a >= 1e6) return '$sign${(a / 1e6).toStringAsFixed(2)}M';
    if (a >= 1e3) return '$sign${(a / 1e3).toStringAsFixed(2)}K';
    return amount(v, maxDecimals: 2);
  }

  static String pct(double v, {int decimals = 2, bool sign = true}) {
    if (!v.isFinite) return '--';
    final p = v.abs().toStringAsFixed(decimals);
    if (v > 0 && sign) return '+$p%';
    if (v < 0) return '-$p%';
    return '$p%';
  }

  static String signed(double v, {int decimals = 2, String symbol = r'$'}) {
    if (!v.isFinite) return '--';
    final sign = v > 0 ? '+' : (v < 0 ? '-' : '');
    return '$sign$symbol${price(v.abs(), decimals: decimals)}';
  }

  static String signedAmount(double v, {int maxDecimals = 4}) {
    if (!v.isFinite) return '--';
    final sign = v > 0 ? '+' : (v < 0 ? '-' : '');
    return '$sign${amount(v.abs(), maxDecimals: maxDecimals)}';
  }

  static String clock(int ts) =>
      DateFormat('HH:mm:ss').format(DateTime.fromMillisecondsSinceEpoch(ts));

  static String dayTime(int ts) =>
      DateFormat('MM-dd HH:mm').format(DateTime.fromMillisecondsSinceEpoch(ts));

  static String fullTime(int ts) => DateFormat('yyyy-MM-dd HH:mm:ss')
      .format(DateTime.fromMillisecondsSinceEpoch(ts));

  static String timeAgo(int ts) {
    final diff = DateTime.now().millisecondsSinceEpoch - ts;
    if (diff < 0) return '刚刚';
    final s = diff ~/ 1000;
    if (s < 60) return '$s 秒前';
    final m = s ~/ 60;
    if (m < 60) return '$m 分钟前';
    final h = m ~/ 60;
    if (h < 24) return '$h 小时前';
    return dayTime(ts);
  }

  /// Number of decimals encoded by an exchange step size, e.g. "0.0001" -> 4.
  static int decimalsOfStep(String step) {
    if (!step.contains('.')) return 0;
    final trimmed = step.replaceAll(RegExp(r'0+$'), '');
    if (!trimmed.contains('.')) return 0;
    return trimmed.split('.').last.length;
  }

  static double roundToStep(double value, String step) {
    final s = double.tryParse(step) ?? 0;
    if (s <= 0) return value;
    return (value / s).roundToDouble() * s;
  }

  static double floorToStep(double value, String step) {
    final s = double.tryParse(step) ?? 0;
    if (s <= 0) return value;
    return (value / s).floorToDouble() * s;
  }

  static double ceilToStep(double value, String step) {
    final s = double.tryParse(step) ?? 0;
    if (s <= 0) return value;
    return (value / s).ceilToDouble() * s;
  }

  static String qty(double v, String lotSz, {int cap = 8}) {
    final d = math.min(decimalsOfStep(lotSz), cap);
    return v.toStringAsFixed(d).replaceFirst(RegExp(r'\.?0+$'), '');
  }

  static double parseNum(String s) =>
      double.tryParse(s.replaceAll(',', '').trim()) ?? 0;

  static String mask(String s, {int keep = 4}) {
    if (s.length <= keep * 2) return '${s.substring(0, math.min(2, s.length))}•••';
    return '${s.substring(0, keep)}••••${s.substring(s.length - 4)}';
  }
}
