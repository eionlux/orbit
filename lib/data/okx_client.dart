import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:http/io_client.dart';

import 'models.dart';

class OkxException implements Exception {
  const OkxException(this.message, {this.code});

  final String message;
  final String? code;

  @override
  String toString() => message;
}

/// Turns noisy socket exceptions into short, actionable UI copy.
String describeOkxError(Object error, {String prefix = '操作失败'}) {
  if (error is OkxException) return error.message;
  final text = error.toString();
  if (text.contains('HandshakeException') ||
      text.contains('TlsException') ||
      text.contains('CERTIFICATE')) {
    return '与 OKX 的安全连接失败，请检查网络或代理设置';
  }
  if (text.contains('SocketException') ||
      text.contains('TimeoutException') ||
      text.contains('Connection timed out') ||
      text.contains('Connection refused') ||
      text.contains('Network is unreachable')) {
    return '连接 OKX 超时。请在设置中开启系统代理，或切换到可访问国际网络的环境';
  }
  final short = text.length > 120 ? '${text.substring(0, 120)}…' : text;
  return '$prefix：$short';
}

class ApiCredentials {
  const ApiCredentials({
    required this.key,
    required this.secret,
    required this.passphrase,
  });

  final String key;
  final String secret;
  final String passphrase;

  bool get isComplete =>
      key.trim().isNotEmpty && secret.trim().isNotEmpty && passphrase.trim().isNotEmpty;

  String get maskedKey {
    final k = key.trim();
    if (k.length <= 8) return '••••••';
    return '${k.substring(0, 4)}••••${k.substring(k.length - 4)}';
  }
}

/// Minimal OKX v5 REST client. Private requests are signed on-device, which is
/// the whole point of Orbit: no server ever sees the API secret.
class OkxClient {
  OkxClient({http.Client? httpClient}) {
    if (httpClient != null) _http = httpClient;
  }

  late http.Client _http = _buildClient();

  String? proxyAddress;
  String baseUrl = 'https://www.okx.com';
  bool simulated = false;

  /// Transient credentials (connection test). The normal path uses
  /// [credentialProvider] so plaintext keys only exist during a request.
  ApiCredentials? credentials;

  /// Decrypts the stored credentials on demand. Must not be cached by callers.
  Future<ApiCredentials?> Function()? credentialProvider;

  bool get hasCredentials =>
      (credentials?.isComplete ?? false) || credentialProvider != null;

  String get hostLabel {
    final uri = Uri.tryParse(baseUrl);
    return uri?.host ?? baseUrl;
  }

  http.Client _buildClient() {
    final inner = HttpClient()
      ..connectionTimeout = const Duration(seconds: 8)
      ..idleTimeout = const Duration(seconds: 15);
    final proxy = proxyAddress?.trim() ?? '';
    inner.findProxy = (uri) =>
        proxy.isEmpty ? 'DIRECT' : 'PROXY $proxy';
    return IOClient(inner);
  }

  /// Dart's HttpClient does not follow the Windows system proxy by default.
  /// Rebuild the client whenever the resolved proxy changes.
  void configureProxy(String? address) {
    final next = (address == null || address.trim().isEmpty) ? null : address.trim();
    if (next == proxyAddress) return;
    proxyAddress = next;
    final old = _http;
    _http = _buildClient();
    old.close();
  }


  // ---------------------------------------------------------------------------
  // Public market data
  // ---------------------------------------------------------------------------

  Future<List<Instrument>> instruments(InstType type) async {
    final data = await _rows(
      'GET',
      '/api/v5/public/instruments',
      query: {'instType': type.api},
    );
    final list = data
        .map((j) => Instrument.fromJson(j, type))
        .where((i) => i.instId.isNotEmpty && i.isLive)
        .toList();
    list.sort((a, b) => a.instId.compareTo(b.instId));
    return list;
  }

  Future<List<Ticker>> tickers(InstType type) async {
    final data = await _rows(
      'GET',
      '/api/v5/market/tickers',
      query: {'instType': type.api},
    );
    return data
        .map((j) => Ticker.fromJson(j, type))
        .where((t) => t.instId.isNotEmpty)
        .toList();
  }

  Future<List<Candle>> candles(
    String instId, {
    String bar = '15m',
    int limit = 120,
  }) async {
    final raw = await _data(
      'GET',
      '/api/v5/market/candles',
      query: {
        'instId': instId,
        'bar': bar,
        'limit': '$limit',
      },
    );
    if (raw is! List) return const [];
    final candles = raw
        .whereType<List>()
        .map(Candle.fromArray)
        .where((c) => c.ts > 0 && c.close > 0)
        .toList();
    candles.sort((a, b) => a.ts.compareTo(b.ts));
    return candles;
  }

  Future<OrderBook> orderBook(String instId, {int size = 20}) async {
    final raw = await _data(
      'GET',
      '/api/v5/market/books',
      query: {'instId': instId, 'sz': '$size'},
    );
    if (raw is List && raw.isNotEmpty && raw.first is Map<String, dynamic>) {
      return OrderBook.fromJson(raw.first as Map<String, dynamic>);
    }
    throw const OkxException('盘口数据为空');
  }

  Future<Ticker> ticker(String instId) async {
    final raw = await _data(
      'GET',
      '/api/v5/market/ticker',
      query: {'instId': instId},
    );
    if (raw is List && raw.isNotEmpty && raw.first is Map<String, dynamic>) {
      final map = raw.first as Map<String, dynamic>;
      final type = instId.endsWith('-SWAP') ? InstType.swap : InstType.spot;
      return Ticker.fromJson(map, type);
    }
    throw const OkxException('行情数据为空');
  }

  // ---------------------------------------------------------------------------
  // Private account / trading
  // ---------------------------------------------------------------------------

  Future<AccountSnapshot> balance() async {
    final map = await _object('GET', '/api/v5/account/balance', auth: true);
    return AccountSnapshot.fromJson(map);
  }

  Future<List<Position>> positions() async {
    final data = await _rows('GET', '/api/v5/account/positions', auth: true);
    return data
        .map(Position.fromJson)
        .where((p) => p.pos != 0)
        .toList();
  }

  Future<List<OrderRec>> pendingOrders({int limit = 100}) async {
    final data = await _rows(
      'GET',
      '/api/v5/trade/orders-pending',
      query: {'limit': '$limit'},
      auth: true,
    );
    return data.map(OrderRec.fromJson).toList();
  }

  Future<List<Fill>> fills({int limit = 20}) async {
    final data = await _rows(
      'GET',
      '/api/v5/trade/fills',
      query: {'limit': '$limit'},
      auth: true,
    );
    return data.map(Fill.fromJson).toList();
  }

  Future<Map<String, dynamic>> accountConfig() async {
    return _object('GET', '/api/v5/account/config', auth: true);
  }

  Future<String> placeOrder({
    required String instId,
    required String tdMode,
    required String side,
    required String ordType,
    required String sz,
    String? px,
    String? posSide,
    String? tgtCcy,
    String? ccy,
    bool? reduceOnly,
  }) async {
    final body = <String, dynamic>{
      'instId': instId,
      'tdMode': tdMode,
      'side': side,
      'ordType': ordType,
      'sz': sz,
      if (px != null && px.isNotEmpty) 'px': px,
      if (posSide != null && posSide.isNotEmpty) 'posSide': posSide,
      if (tgtCcy != null && tgtCcy.isNotEmpty) 'tgtCcy': tgtCcy,
      if (ccy != null && ccy.isNotEmpty) 'ccy': ccy,
      if (reduceOnly == true) 'reduceOnly': true,
    };

    final data = await _rows(
      'POST',
      '/api/v5/trade/order',
      body: body,
      auth: true,
    );
    if (data.isEmpty) throw const OkxException('下单返回为空');
    final row = data.first;
    final sCode = (row['sCode'] ?? '0').toString();
    if (sCode != '0') {
      throw OkxException(
        _friendly(row['sMsg']?.toString() ?? '下单失败', sCode),
        code: sCode,
      );
    }
    return (row['ordId'] ?? '').toString();
  }

  Future<void> cancelOrder(String instId, String ordId) async {
    final data = await _rows(
      'POST',
      '/api/v5/trade/cancel-order',
      body: {'instId': instId, 'ordId': ordId},
      auth: true,
    );
    if (data.isNotEmpty) {
      final row = data.first;
      final sCode = (row['sCode'] ?? '0').toString();
      if (sCode != '0') {
        throw OkxException(
          _friendly(row['sMsg']?.toString() ?? '撤单失败', sCode),
          code: sCode,
        );
      }
    }
  }

  Future<void> setLeverage({
    String? instId,
    String? ccy,
    required int lever,
    String mgnMode = 'cross',
    String? posSide,
  }) async {
    final data = await _rows(
      'POST',
      '/api/v5/account/set-leverage',
      body: {
        'instId': ?instId,
        // Cross MARGIN leverage is set per currency; OKX answers 50014 when
        // both ccy and a usable instId are missing.
        'ccy': ?ccy,
        'lever': '$lever',
        'mgnMode': mgnMode,
        'posSide': ?posSide,
      },
      auth: true,
    );
    if (data.isNotEmpty) {
      final row = data.first;
      final sCode = (row['sCode'] ?? '0').toString();
      if (sCode != '0') {
        throw OkxException(
          _friendly(row['sMsg']?.toString() ?? '设置杠杆失败', sCode),
          code: sCode,
        );
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Transport / signing
  // ---------------------------------------------------------------------------

  Future<dynamic> _data(
    String method,
    String path, {
    Map<String, String>? query,
    Object? body,
    bool auth = false,
  }) async {
    final qs = query == null
        ? ''
        : query.entries
            .map((e) =>
                '${Uri.encodeQueryComponent(e.key)}=${Uri.encodeQueryComponent(e.value)}')
            .join('&');
    final requestPath = qs.isEmpty ? path : '$path?$qs';
    final uri = Uri.parse('${baseUrl.replaceAll(RegExp(r'/+$'), '')}$requestPath');

    final headers = <String, String>{
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'User-Agent': 'Orbit/1.0.0 (Flutter)',
    };
    if (simulated) headers['x-simulated-trading'] = '1';

    if (auth) {
      final cred = credentials ?? await credentialProvider?.call();
      if (cred == null || !cred.isComplete) {
        throw const OkxException('尚未绑定 API 密钥');
      }
      final timestamp = _isoNow();
      final bodyText = body == null ? '' : jsonEncode(body);
      final signature = _sign(timestamp, method, requestPath, bodyText, cred.secret);
      headers.addAll({
        'OK-ACCESS-KEY': cred.key,
        'OK-ACCESS-SIGN': signature,
        'OK-ACCESS-TIMESTAMP': timestamp,
        'OK-ACCESS-PASSPHRASE': cred.passphrase,
      });
    }

    late http.Response res;
    try {
      final request = http.Request(method, uri)..headers.addAll(headers);
      if (body != null) request.body = jsonEncode(body);
      final streamed = await _http.send(request).timeout(
            const Duration(seconds: 12),
          );
      res = await http.Response.fromStream(streamed).timeout(
            const Duration(seconds: 12),
          );
    } on TimeoutException {
      throw const OkxException(
        '连接 OKX 超时。请检查网络，或在设置中开启系统代理',
      );
    } catch (e) {
      if (e is OkxException) rethrow;
      throw OkxException(
        '无法连接 $hostLabel。请检查网络，或在设置中开启系统代理',
      );
    }

    dynamic decoded;
    try {
      decoded = jsonDecode(utf8.decode(res.bodyBytes));
    } catch (_) {
      throw OkxException(
        res.statusCode == 200
            ? 'OKX 返回了非 JSON 内容，可能被网络或地区限制'
            : '网络错误 HTTP ${res.statusCode}',
      );
    }

    if (decoded is! Map<String, dynamic>) {
      throw const OkxException('OKX 响应格式异常');
    }

    final code = (decoded['code'] ?? '0').toString();
    if (code != '0') {
      // OKX wraps per-order failures as `code=1 / All operations failed`; the
      // real reason (余额不足、账户模式不支持等) lives in data[0].sCode/sMsg.
      // Surface that instead of the useless top-level message.
      final rawData = decoded['data'];
      if (rawData is List && rawData.isNotEmpty) {
        final first = rawData.first;
        if (first is Map) {
          final subCode = (first['sCode'] ?? '0').toString();
          final subMsg = (first['sMsg'] ?? '').toString();
          if (subCode != '0' && subMsg.isNotEmpty) {
            throw OkxException(_friendly(subMsg, subCode), code: subCode);
          }
        }
      }
      final msg = (decoded['msg'] ?? '').toString();
      throw OkxException(_friendly(msg, code), code: code);
    }

    if (res.statusCode >= 400) {
      throw OkxException('网络错误 HTTP ${res.statusCode}');
    }
    return decoded['data'];
  }

  Future<List<Map<String, dynamic>>> _rows(
    String method,
    String path, {
    Map<String, String>? query,
    Object? body,
    bool auth = false,
  }) async {
    final raw = await _data(method, path, query: query, body: body, auth: auth);
    if (raw is! List) return const [];
    return raw.whereType<Map<String, dynamic>>().toList();
  }

  Future<Map<String, dynamic>> _object(
    String method,
    String path, {
    Map<String, String>? query,
    bool auth = false,
  }) async {
    final rows = await _rows(method, path, query: query, auth: auth);
    if (rows.isEmpty) throw const OkxException('OKX 响应数据为空');
    return rows.first;
  }

  String _sign(
    String timestamp,
    String method,
    String requestPath,
    String body,
    String secret,
  ) {
    final payload = '$timestamp$method$requestPath$body';
    final hmac = Hmac(sha256, utf8.encode(secret));
    return base64Encode(hmac.convert(utf8.encode(payload)).bytes);
  }

  String _isoNow() {
    final n = DateTime.now().toUtc();
    String two(int v) => v.toString().padLeft(2, '0');
    String three(int v) => v.toString().padLeft(3, '0');
    return '${n.year}-${two(n.month)}-${two(n.day)}T${two(n.hour)}:'
        '${two(n.minute)}:${two(n.second)}.${three(n.millisecond)}Z';
  }

  String _friendly(String raw, String? code) {
    switch (code) {
      case '50111':
        return 'API Key 无效，请确认 Key 与模拟盘/实盘环境是否匹配';
      case '50113':
        return '签名错误，请检查 Secret Key 是否完整复制';
      case '50105':
        return '请求时间戳过期，请校准系统时间后重试';
      case '50110':
        return '当前 IP 不在 API 白名单，请到 OKX 后台添加或关闭 IP 限制';
      case '50102':
        return '请求头时间戳格式错误';
      case '50011':
        return '请求过于频繁，请稍后再试';
      case '51008':
        return '账户可用余额不足';
      case '51020':
        return '下单数量低于交易对最小限制';
      case '50014':
        return '现货杠杆全仓下单缺少保证金币种（ccy），请更新客户端后重试';
      case '54117':
        return '你的 OKX 账户处于「合约模式」，该模式已不允许现货杠杆开新仓。'
            '请到 OKX 网页/App → 资产 → 账户模式，切换为「多币种保证金模式」或「组合保证金模式」'
            '（这两种模式合约与现货杠杆都保留），再回来用全仓 Cross 下单；已有仓位可在持仓页平掉';
      case '51010':
        return '当前账户模式不支持该操作。现货杠杆需要把 OKX 账户升级为「单币种保证金」或「跨币种保证金」模式';
      case '51127':
        return '可借币额度不足，请降低数量或提高倍数前先归还负债';
      case '51169':
        return '该交易对当前不允许杠杆交易';
      case '51004':
        return '下单数量超过最大可开仓位';
      case '51121':
        return '下单数量必须是合约张数的整数倍';
      case '51000':
        return raw.isEmpty ? '下单参数错误' : raw;
      case '51001':
        return '交易对不存在或已下线';
      case '51006':
        return '委托价格超出允许的限价范围';
      default:
        if (raw.contains('All operations failed')) {
          return '下单被拒（All operations failed）：最常见原因是账户仍是「简单交易模式」，'
              '不支持现货杠杆。请到 OKX 网页/App 把账户模式升级为「单币种保证金」或'
              '「跨币种保证金」；其次检查余额与该交易对是否支持 MARGIN';
        }
        if (raw.isEmpty) return 'OKX 请求失败${code == null ? '' : '（$code）'}';
        return raw;
    }
  }

  @visibleForTesting
  String debugSign(String ts, String method, String path, String body, String secret) =>
      _sign(ts, method, path, body, secret);

  void dispose() => _http.close();
}
