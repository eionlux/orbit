import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../core/theme.dart';
import 'system_proxy.dart';

import 'api_vault.dart';
import 'okx_client.dart';

class SettingsStore extends ChangeNotifier {
  SettingsStore(this.api);

  final OkxClient api;

  ApiVault get _vault => ApiVault.instance;
  static const _kHost = 'orbit.okx.host';
  static const _kSimulated = 'orbit.okx.simulated';
  static const _kHide = 'orbit.ui.hideBalances';
  static const _kFollowProxy = 'orbit.net.followSystemProxy';
  static const _kManualProxy = 'orbit.net.manualProxy';
  static const _kSkin = 'orbit.ui.skin';

  static const hostPrimary = 'https://www.okx.com';
  static const hostAlt = 'https://okx.com';

  bool loaded = false;
  bool simulated = false;
  bool hideBalances = false;
  bool followSystemProxy = true;
  String manualProxy = '';
  String? systemProxy;
  String host = hostPrimary;
  String? storageError;

  /// Which skin the app wears: white paper or black carbon.
  OrbitSkin skin = OrbitSkin.paper;

  bool get isNight => skin == OrbitSkin.carbon;

  /// Bumped whenever the stored credentials change, so listeners can refresh
  /// without ever seeing key material.
  int credentialVersion = 0;

  SharedPreferences? _prefs;

  bool get hasCredentials => _vault.hasRecords && !locked;
  bool get locked => _vault.locked;
  bool get passwordMode => _vault.passwordMode;
  String? get maskedKey => _vault.hasRecords ? _vault.maskedKey : null;

  bool get isSimulated => simulated;

  String get nodeLabel => host == hostAlt ? 'OKX 备用域名' : 'OKX 主站';

  String? get effectiveProxy {
    final manual = manualProxy.trim();
    if (manual.isNotEmpty) return manual;
    if (followSystemProxy) return systemProxy;
    return null;
  }

  String get proxyLabel {
    final manual = manualProxy.trim();
    if (manual.isNotEmpty) return manual;
    if (!followSystemProxy) return '直连';
    return systemProxy ?? '直连（未检测到系统代理）';
  }

  Future<void> load() async {
    try {
      _prefs = await SharedPreferences.getInstance();
      host = _prefs?.getString(_kHost) ?? hostPrimary;
      if (host == 'https://aws.okx.com') host = hostAlt;
      simulated = _prefs?.getBool(_kSimulated) ?? false;
      hideBalances = _prefs?.getBool(_kHide) ?? false;
      followSystemProxy = _prefs?.getBool(_kFollowProxy) ?? true;
      manualProxy = _prefs?.getString(_kManualProxy) ?? '';
      skin = (_prefs?.getString(_kSkin) == 'carbon')
          ? OrbitSkin.carbon
          : OrbitSkin.paper;
    } catch (e) {
      debugPrint('prefs load failed: $e');
    }

    systemProxy = await SystemProxy.detect();
    debugPrint('system proxy: $systemProxy');

    try {
      await _vault.init();
    } catch (e) {
      storageError = '加密存储不可用：$e';
      debugPrint(storageError);
    }

    _apply();
    loaded = true;
    notifyListeners();
  }

  Future<void> saveCredentials(ApiCredentials cred) async {
    if (!cred.isComplete) {
      throw const OkxException('请完整填写 API Key、Secret Key 与 Passphrase');
    }
    try {
      await _vault.saveCredentials(cred);
    } catch (e) {
      if (e is OkxException) rethrow;
      storageError = '加密存储写入失败：$e';
      debugPrint(storageError);
      throw OkxException(storageError!);
    }
    storageError = null;
    credentialVersion++;
    _apply();
    notifyListeners();
  }

  Future<void> clearCredentials() async {
    try {
      await _vault.clear();
    } catch (e) {
      debugPrint('vault clear failed: $e');
    }
    credentialVersion++;
    _apply();
    notifyListeners();
  }

  // ---------------------------------------------------------------------------
  // Unlock password
  // ---------------------------------------------------------------------------

  Future<void> unlock(String password) async {
    await _vault.unlock(password);
    credentialVersion++;
    _apply();
    notifyListeners();
  }

  Future<void> enableUnlockPassword(String password) async {
    await _vault.enablePassword(password);
    notifyListeners();
  }

  Future<void> disableUnlockPassword(String password) async {
    await _vault.disablePassword(password);
    notifyListeners();
  }

  void lock() {
    _vault.lock();
    _apply();
    notifyListeners();
  }

  // ---------------------------------------------------------------------------
  // Non-secret settings
  // ---------------------------------------------------------------------------

  Future<void> setHost(String value) async {
    if (value == host) return;
    host = value;
    _apply();
    await _prefs?.setString(_kHost, host);
    notifyListeners();
  }

  Future<void> setSimulated(bool value) async {
    if (value == simulated) return;
    simulated = value;
    _apply();
    await _prefs?.setBool(_kSimulated, simulated);
    notifyListeners();
  }

  Future<void> setHideBalances(bool value) async {
    hideBalances = value;
    await _prefs?.setBool(_kHide, hideBalances);
    notifyListeners();
  }

  Future<void> setSkin(OrbitSkin value) async {
    if (value == skin) return;
    skin = value;
    await _prefs?.setString(_kSkin, value == OrbitSkin.carbon ? 'carbon' : 'paper');
    notifyListeners();
  }

  Future<void> setFollowSystemProxy(bool value) async {
    if (value == followSystemProxy) return;
    followSystemProxy = value;
    _apply();
    await _prefs?.setBool(_kFollowProxy, followSystemProxy);
    notifyListeners();
  }

  Future<void> setManualProxy(String value) async {
    final next = value.trim();
    if (next == manualProxy) return;
    manualProxy = next;
    _apply();
    await _prefs?.setString(_kManualProxy, manualProxy);
    notifyListeners();
  }

  void _apply() {
    api.baseUrl = host;
    api.simulated = simulated;
    // Plaintext never lives in the store: the client decrypts per request.
    api.credentialProvider = hasCredentials ? _vault.readCredentials : null;
    api.configureProxy(effectiveProxy);
  }
}
