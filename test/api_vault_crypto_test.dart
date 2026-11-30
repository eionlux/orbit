import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:orbit/data/api_vault.dart';

void main() {
  test('PBKDF2 derives a stable 32-byte key', () {
    final salt = Uint8List.fromList(List.generate(16, (i) => i));
    final a = ApiVault.debugPbkdf2(utf8.encode('master-key'), salt, 20000);
    final b = ApiVault.debugPbkdf2(utf8.encode('master-key'), salt, 20000);
    expect(a.length, 32);
    expect(a, orderedEquals(b));
    final c = ApiVault.debugPbkdf2(utf8.encode('other-key'), salt, 20000);
    expect(a, isNot(orderedEquals(c)));
  });

  test('AES-256-CBC roundtrip restores the plaintext', () {
    final key = ApiVault.debugPbkdf2(
      utf8.encode('master'),
      ApiVault.debugRandomBytes(16),
      20000,
    );
    final iv = ApiVault.debugRandomBytes(16);
    final plain = Uint8List.fromList(utf8.encode('okx-secret-密钥-1234567890'));
    final ct = ApiVault.debugAesCbc(plain, key, iv, encrypt: true);
    expect(ct, isNot(orderedEquals(plain)));
    final back = ApiVault.debugAesCbc(ct, key, iv, encrypt: false);
    expect(utf8.decode(back), 'okx-secret-密钥-1234567890');
  });

  test('wrong key fails to decrypt (PKCS7 padding rejects)', () {
    final salt = ApiVault.debugRandomBytes(16);
    final key = ApiVault.debugPbkdf2(utf8.encode('right'), salt, 20000);
    final wrong = ApiVault.debugPbkdf2(utf8.encode('wrong'), salt, 20000);
    final iv = ApiVault.debugRandomBytes(16);
    final ct = ApiVault.debugAesCbc(
      Uint8List.fromList(utf8.encode('secret')),
      key,
      iv,
      encrypt: true,
    );
    expect(
      () => ApiVault.debugAesCbc(ct, wrong, iv, encrypt: false),
      throwsA(anything),
    );
  });
}