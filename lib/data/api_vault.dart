import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:device_info_plus/device_info_plus.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:hive/hive.dart';
import 'package:pointycastle/export.dart';

import 'okx_client.dart';
import 'secret_vault.dart';

/// Encrypted local storage for the OKX API credentials.
///
/// Scheme (self-use app, no server):
///   * A random 256-bit master key lives in the platform secure container
///     (flutter_secure_storage: Android Keystore-backed prefs / Windows DPAPI).
///   * An AES-256 key is derived from the master key with PBKDF2-HMAC-SHA256
///     (per-vault random salt, 120k iterations) and kept only in memory.
///   * apiKey / secret / passphrase are encrypted with AES-256-CBC + PKCS7,
///     each with its own random IV. Only ciphertext + IV + salt reach Hive.
///   * Optional unlock-password mode: the master key is wrapped with a key
///     derived from PBKDF2(password + device fingerprint) and stored in Hive;
///     the plaintext master is then removed from the secure container and the
///     app starts locked until the password is entered.
///
/// Plaintext credentials are decrypted per private request and the byte
/// buffers are zeroed afterwards. Dart strings are immutable and cannot be
/// wiped, so the decrypt window is kept as short as possible. Nothing here
/// ever logs key material.
class ApiVault {
  ApiVault._();

  static final ApiVault instance = ApiVault._();

  static const boxName = 'orbit_vault';
  static const _kMaster = 'orbit.vault.masterKey';
  static const _kSalt = 'kdfSalt';
  static const _kKey = 'apiKey';
  static const _kSecret = 'secretKey';
  static const _kPass = 'passphrase';
  static const _kMasked = 'maskedKey';
  static const _kPwMode = 'pwMode';
  static const _kWrap = 'masterWrap';
  static const _kPbkdfIters = 120000;
  static const _kWrapIters = 150000;

  static const _secure = FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
  );

  Box? _box;
  Uint8List? _aesKey; // derived data key, memory only
  Uint8List? _master; // memory only while unlocked
  bool _passwordMode = false;
  bool _ready = false;

  Box get _b {
    final box = _box;
    if (box == null) {
      throw const OkxException('加密存储尚未初始化');
    }
    return box;
  }

  bool get passwordMode => _passwordMode;
  bool get locked => _passwordMode && _aesKey == null;
  bool get hasRecords => _box?.containsKey(_kKey) ?? false;
  String? get maskedKey => _b.get(_kMasked) as String?;

  /// Opens the box, restores the master key and migrates any credentials
  /// saved by the previous plaintext-in-secure-storage scheme.
  Future<void> init() async {
    if (_ready) return;
    _box = await Hive.openBox(boxName);
    _passwordMode = _b.get(_kPwMode) == true;

    if (!_passwordMode) {
      final stored = await _secure.read(key: _kMaster);
      if (stored != null && stored.isNotEmpty) {
        _master = base64Decode(stored);
        _deriveDataKey();
      }
    }
    await _migrateLegacy();
    _ready = true;
  }

  Future<void> _migrateLegacy() async {
    if (hasRecords || locked) return;
    try {
      final legacy = SecretVault.instance;
      final key = await legacy.read('orbit.okx.apiKey');
      final secret = await legacy.read('orbit.okx.secretKey');
      final pass = await legacy.read('orbit.okx.passphrase');
      if (key == null || secret == null || pass == null || key.isEmpty) return;
      await saveCredentials(
        ApiCredentials(key: key, secret: secret, passphrase: pass),
      );
      await legacy.delete('orbit.okx.apiKey');
      await legacy.delete('orbit.okx.secretKey');
      await legacy.delete('orbit.okx.passphrase');
    } catch (_) {
      // Migration is best-effort; the user can re-enter the keys.
    }
  }

  // ---------------------------------------------------------------------------
  // Credentials
  // ---------------------------------------------------------------------------

  Future<void> saveCredentials(ApiCredentials cred) async {
    if (locked) throw const OkxException('请先解锁应用');
    await _ensureMaster();
    _deriveDataKey();

    await _putEncrypted(_kKey, cred.key.trim());
    await _putEncrypted(_kSecret, cred.secret.trim());
    await _putEncrypted(_kPass, cred.passphrase.trim());
    await _b.put(_kMasked, cred.maskedKey);
  }

  /// Decrypts the credentials for one private request. Callers must not keep
  /// the result around; the underlying byte buffers are zeroed before return.
  Future<ApiCredentials?> readCredentials() async {
    if (!hasRecords || locked) return null;
    final key = _aesKey;
    if (key == null) return null;
    return ApiCredentials(
      key: _getDecrypted(_kKey, key),
      secret: _getDecrypted(_kSecret, key),
      passphrase: _getDecrypted(_kPass, key),
    );
  }

  Future<void> clear() async {
    await _b.delete(_kKey);
    await _b.delete(_kSecret);
    await _b.delete(_kPass);
    await _b.delete(_kMasked);
    await _b.delete(_kWrap);
    await _b.delete(_kPwMode);
    await _b.delete(_kSalt);
    await _secure.delete(key: _kMaster);
    _passwordMode = false;
    _wipe(_aesKey);
    _wipe(_master);
    _aesKey = null;
    _master = null;
  }

  // ---------------------------------------------------------------------------
  // Unlock-password mode
  // ---------------------------------------------------------------------------

  Future<void> enablePassword(String password) async {
    if (password.length < 4) {
      throw const OkxException('解锁手势至少连接 4 个点');
    }
    if (locked) throw const OkxException('请先解锁应用');
    await _ensureMaster();
    final master = _master!;
    final fingerprint = await _deviceFingerprint();
    final salt = _randomBytes(16);
    final wrapKey = _pbkdf2(
      utf8.encode('$password|$fingerprint'),
      salt,
      _kWrapIters,
    );
    final iv = _randomBytes(16);
    final ct = _aesCbc(master, wrapKey, iv, encrypt: true);
    await _b.put(_kWrap, {
      'ct': base64Encode(ct),
      'iv': base64Encode(iv),
      'salt': base64Encode(salt),
    });
    await _b.put(_kPwMode, true);
    await _secure.delete(key: _kMaster);
    _wipe(wrapKey);
    _passwordMode = true;
  }

  Future<void> disablePassword(String password) async {
    if (!_passwordMode) return;
    if (locked) {
      await unlock(password);
    } else {
      // Verify the password even when already unlocked.
      await _unwrapMaster(password);
    }
    final master = _master;
    if (master == null) throw const OkxException('主密钥不可用');
    await _secure.write(key: _kMaster, value: base64Encode(master));
    await _b.delete(_kWrap);
    await _b.put(_kPwMode, false);
    _passwordMode = false;
  }

  Future<void> unlock(String password) async {
    if (!_passwordMode) return;
    final master = await _unwrapMaster(password);
    _wipe(_master);
    _master = master;
    _deriveDataKey();
    // Verify the data key actually opens the records (wrong-device guard).
    if (hasRecords) {
      try {
        _getDecrypted(_kKey, _aesKey!);
      } catch (_) {
        _wipe(_aesKey);
        _wipe(_master);
        _aesKey = null;
        _master = null;
        throw const OkxException('解锁失败：密钥校验未通过');
      }
    }
  }

  void lock() {
    if (!_passwordMode) return;
    _wipe(_aesKey);
    _wipe(_master);
    _aesKey = null;
    _master = null;
  }

  Future<Uint8List> _unwrapMaster(String password) async {
    final raw = _b.get(_kWrap);
    if (raw is! Map) throw const OkxException('未设置解锁手势');
    final rec = Map<String, dynamic>.from(raw);
    final fingerprint = await _deviceFingerprint();
    final salt = base64Decode(rec['salt'] as String);
    final wrapKey = _pbkdf2(
      utf8.encode('$password|$fingerprint'),
      salt,
      _kWrapIters,
    );
    try {
      final master = _aesCbc(
        base64Decode(rec['ct'] as String),
        wrapKey,
        base64Decode(rec['iv'] as String),
        encrypt: false,
      );
      if (master.length != 32) throw const OkxException('bad master');
      return master;
    } on OkxException {
      rethrow;
    } catch (_) {
      throw const OkxException('解锁手势不正确');
    } finally {
      _wipe(wrapKey);
    }
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  Future<void> _ensureMaster() async {
    if (_master != null) return;
    final stored = await _secure.read(key: _kMaster);
    if (stored != null && stored.isNotEmpty) {
      _master = base64Decode(stored);
      return;
    }
    final fresh = _randomBytes(32);
    await _secure.write(key: _kMaster, value: base64Encode(fresh));
    _master = fresh;
  }

  void _deriveDataKey() {
    final master = _master;
    if (master == null) return;
    var saltRaw = _b.get(_kSalt);
    Uint8List salt;
    if (saltRaw is String && saltRaw.isNotEmpty) {
      salt = base64Decode(saltRaw);
    } else {
      salt = _randomBytes(16);
      _b.put(_kSalt, base64Encode(salt));
    }
    _wipe(_aesKey);
    _aesKey = _pbkdf2(master, salt, _kPbkdfIters);
  }

  Future<void> _putEncrypted(String field, String value) async {
    final key = _aesKey!;
    final iv = _randomBytes(16);
    final plain = Uint8List.fromList(utf8.encode(value));
    try {
      final ct = _aesCbc(plain, key, iv, encrypt: true);
      await _b.put(field, {
        'ct': base64Encode(ct),
        'iv': base64Encode(iv),
      });
    } finally {
      _wipe(plain);
    }
  }

  String _getDecrypted(String field, Uint8List key) {
    final raw = _b.get(field);
    if (raw is! Map) throw const OkxException('密钥记录缺失，请重新绑定');
    final rec = Map<String, dynamic>.from(raw);
    final plain = _aesCbc(
      base64Decode(rec['ct'] as String),
      key,
      base64Decode(rec['iv'] as String),
      encrypt: false,
    );
    try {
      return utf8.decode(plain);
    } finally {
      _wipe(plain);
    }
  }

  static Uint8List _pbkdf2(List<int> password, Uint8List salt, int iterations) {
    final derivator = PBKDF2KeyDerivator(HMac(SHA256Digest(), 64))
      ..init(Pbkdf2Parameters(salt, iterations, 32));
    return derivator.process(Uint8List.fromList(password));
  }

  static Uint8List _aesCbc(
    Uint8List input,
    Uint8List key,
    Uint8List iv, {
    required bool encrypt,
  }) {
    final cipher = PaddedBlockCipherImpl(
      PKCS7Padding(),
      CBCBlockCipher(AESEngine()),
    )..init(
        encrypt,
        PaddedBlockCipherParameters<ParametersWithIV<KeyParameter>, Null>(
          ParametersWithIV<KeyParameter>(KeyParameter(key), iv),
          null,
        ),
      );
    return cipher.process(input);
  }

  static Uint8List _randomBytes(int n) {
    final rng = Random.secure();
    return Uint8List.fromList(List.generate(n, (_) => rng.nextInt(256)));
  }

  static void _wipe(Uint8List? bytes) {
    if (bytes == null) return;
    for (var i = 0; i < bytes.length; i++) {
      bytes[i] = 0;
    }
  }

  @visibleForTesting
  static Uint8List debugAesCbc(
    Uint8List input,
    Uint8List key,
    Uint8List iv, {
    required bool encrypt,
  }) =>
      _aesCbc(input, key, iv, encrypt: encrypt);

  @visibleForTesting
  static Uint8List debugPbkdf2(List<int> password, Uint8List salt, int iterations) =>
      _pbkdf2(password, salt, iterations);

  @visibleForTesting
  static Uint8List debugRandomBytes(int n) => _randomBytes(n);

  static Future<String> _deviceFingerprint() async {
    try {
      final info = DeviceInfoPlugin();
      if (Platform.isAndroid) {
        final a = await info.androidInfo;
        return '${a.brand}|${a.manufacturer}|${a.model}|${a.device}|${a.product}';
      }
      if (Platform.isWindows) {
        final w = await info.windowsInfo;
        return '${w.deviceId}|${w.computerName}';
      }
    } catch (_) {
      // Fall through to a stable-ish OS fingerprint.
    }
    return Platform.operatingSystemVersion;
  }
}
