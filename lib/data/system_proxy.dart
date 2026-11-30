import 'dart:io';

/// Dart's HttpClient ignores the Windows system proxy by default, which breaks
/// OKX on networks that rely on Clash / v2ray style proxies. Detect it once at
/// startup and hand the address to [OkxClient.configureProxy].
class SystemProxy {
  const SystemProxy._();

  static Future<String?> detect() async {
    for (final name in const [
      'HTTPS_PROXY',
      'https_proxy',
      'HTTP_PROXY',
      'http_proxy',
      'ALL_PROXY',
      'all_proxy',
    ]) {
      final value = Platform.environment[name];
      if (value != null && value.trim().isNotEmpty) {
        return _normalize(value);
      }
    }

    if (!Platform.isWindows) return null;
    const key = r'HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings';
    try {
      final enabled = await Process.run(
        'reg',
        ['query', key, '/v', 'ProxyEnable'],
      ).timeout(const Duration(seconds: 4));
      final enabledOut = enabled.stdout.toString();
      if (!RegExp(r'ProxyEnable\s+REG_DWORD\s+0x1\b').hasMatch(enabledOut)) {
        return null;
      }

      final server = await Process.run(
        'reg',
        ['query', key, '/v', 'ProxyServer'],
      ).timeout(const Duration(seconds: 4));
      final raw = _regSz(server.stdout.toString());
      if (raw == null || raw.isEmpty) return null;
      return _normalize(raw);
    } catch (_) {
      return null;
    }
  }

  static String? _regSz(String output) {
    for (final line in output.split('\n')) {
      final match = RegExp(r'ProxyServer\s+REG_SZ\s+(.+)$').firstMatch(line.trim());
      if (match != null) return match.group(1)!.trim();
    }
    return null;
  }

  static String _normalize(String value) {
    var raw = value.trim();

    // Per-protocol form: "http=127.0.0.1:7890;https=127.0.0.1:7890"
    final https = RegExp(r'(?:^|[;,\s])https=([^;,\s]+)').firstMatch(raw);
    final http = RegExp(r'(?:^|[;,\s])http=([^;,\s]+)').firstMatch(raw);
    raw = https?.group(1) ?? http?.group(1) ?? raw;

    raw = raw.replaceFirst(RegExp(r'^[a-zA-Z0-9]+://'), '');
    raw = raw.split(';').first.trim();
    final hostPort = RegExp(r'([^/\s:]+):(\d{2,5})').firstMatch(raw);
    if (hostPort == null) return raw;
    return '${hostPort.group(1)}:${hostPort.group(2)}';
  }
}
