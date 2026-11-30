import 'dart:convert';
import 'dart:ffi';
import 'dart:io';

import 'package:ffi/ffi.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Encrypted local storage for API credentials.
///
/// Windows: DPAPI (CryptProtectData) bound to the current Windows user.
/// Android: AES/GCM key kept in the Android Keystore (see MainActivity.kt).
abstract class SecretVault {
  static final SecretVault instance = _create();

  static SecretVault _create() {
    if (Platform.isWindows) return const _WindowsVault();
    if (Platform.isAndroid) return const _AndroidVault();
    return const _FallbackVault();
  }

  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class _Prefs {
  static const prefix = 'orbit.vault.';
}

class _WindowsVault implements SecretVault {
  const _WindowsVault();

  static final DynamicLibrary _crypt32 = DynamicLibrary.open('crypt32.dll');
  static final DynamicLibrary _kernel32 = DynamicLibrary.open('kernel32.dll');

  static final _protect = _crypt32.lookupFunction<_CryptNative, _CryptDart>(
    'CryptProtectData',
  );
  static final _unprotect = _crypt32.lookupFunction<_CryptNative, _CryptDart>(
    'CryptUnprotectData',
  );
  static final _localFree = _kernel32.lookupFunction<_LocalFreeNative, _LocalFreeDart>(
    'LocalFree',
  );

  @override
  Future<String?> read(String key) async {
    final prefs = await SharedPreferences.getInstance();
    final encoded = prefs.getString('${_Prefs.prefix}w.$key');
    if (encoded == null || encoded.isEmpty) return null;
    final plain = _dpapi(base64Decode(encoded), protect: false);
    return utf8.decode(plain);
  }

  @override
  Future<void> write(String key, String value) async {
    final cipher = _dpapi(utf8.encode(value), protect: true);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('${_Prefs.prefix}w.$key', base64Encode(cipher));
  }

  @override
  Future<void> delete(String key) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('${_Prefs.prefix}w.$key');
  }

  Uint8List _dpapi(Uint8List input, {required bool protect}) {
    final inBlob = calloc<_Blob>();
    final outBlob = calloc<_Blob>();
    final data = calloc<Uint8>(input.isEmpty ? 1 : input.length);
    if (input.isNotEmpty) {
      data.asTypedList(input.length).setAll(0, input);
    }
    inBlob.ref.cbData = input.length;
    inBlob.ref.pbData = data;

    try {
      final result = protect
          ? _protect(inBlob, nullptr, nullptr, nullptr, nullptr, 0x1, outBlob)
          : _unprotect(inBlob, nullptr, nullptr, nullptr, nullptr, 0x1, outBlob);
      if (result == 0) {
        throw PlatformException(
          code: 'dpapi_error',
          message: 'Windows DPAPI 操作失败（错误码 $result）',
        );
      }
      final bytes = Uint8List.fromList(
        outBlob.ref.pbData.asTypedList(outBlob.ref.cbData),
      );
      _localFree(outBlob.ref.pbData.cast());
      return bytes;
    } finally {
      calloc.free(inBlob);
      calloc.free(outBlob);
      calloc.free(data);
    }
  }
}

typedef _CryptNative = Int32 Function(
  Pointer<_Blob>,
  Pointer<Void>,
  Pointer<_Blob>,
  Pointer<Void>,
  Pointer<Void>,
  Uint32,
  Pointer<_Blob>,
);
typedef _CryptDart = int Function(
  Pointer<_Blob>,
  Pointer<Void>,
  Pointer<_Blob>,
  Pointer<Void>,
  Pointer<Void>,
  int,
  Pointer<_Blob>,
);
typedef _LocalFreeNative = Pointer<Void> Function(Pointer<Void>);
typedef _LocalFreeDart = Pointer<Void> Function(Pointer<Void>);

final class _Blob extends Struct {
  @Uint32()
  external int cbData;

  external Pointer<Uint8> pbData;
}

class _AndroidVault implements SecretVault {
  const _AndroidVault();

  static const MethodChannel _channel = MethodChannel('orbit/secret_vault');

  @override
  Future<String?> read(String key) =>
      _channel.invokeMethod<String>('read', {'key': key});

  @override
  Future<void> write(String key, String value) =>
      _channel.invokeMethod<void>('write', {'key': key, 'value': value});

  @override
  Future<void> delete(String key) =>
      _channel.invokeMethod<void>('delete', {'key': key});
}

/// Only used on desktop platforms other than Windows. Orbit ships for Windows
/// and Android, so this is a defensive fallback rather than a security promise.
class _FallbackVault implements SecretVault {
  const _FallbackVault();

  @override
  Future<String?> read(String key) async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString('${_Prefs.prefix}f.$key');
  }

  @override
  Future<void> write(String key, String value) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('${_Prefs.prefix}f.$key', value);
  }

  @override
  Future<void> delete(String key) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('${_Prefs.prefix}f.$key');
  }
}
