import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app_state.dart';
import '../../core/background.dart';
import '../../core/glass.dart';
import '../../core/theme.dart';
import '../../ui/glass/pattern_lock.dart';
import '../../data/okx_client.dart';
import '../../data/settings_store.dart';

class SettingsPage extends StatefulWidget {
  const SettingsPage({super.key});

  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  late final OrbitState _state = OrbitScope.of(context);
  late final SettingsStore _settings = _state.settings;

  // Never prefill saved keys: plaintext must not sit in the widget tree.
  final TextEditingController _keyController = TextEditingController();
  final TextEditingController _secretController = TextEditingController();
  final TextEditingController _passController = TextEditingController();
  late final TextEditingController _proxyController = TextEditingController(
    text: _settings.manualProxy,
  );

  bool _showKey = false;
  bool _showSecret = false;
  bool _showPass = false;
  bool _testing = false;
  bool _saving = false;
  String? _message;
  bool _messageError = false;

  @override
  void dispose() {
    _keyController.dispose();
    _secretController.dispose();
    _passController.dispose();
    _proxyController.dispose();
    super.dispose();
  }

  ApiCredentials _collect() => ApiCredentials(
    key: _keyController.text.trim(),
    secret: _secretController.text.trim(),
    passphrase: _passController.text.trim(),
  );

  void _setMessage(String? message, {bool error = false}) {
    if (!mounted) return;
    setState(() {
      _message = message;
      _messageError = error;
    });
  }

  Future<void> _test() async {
    final cred = _collect();
    final useSaved = !cred.isComplete && _settings.hasCredentials;
    if (!cred.isComplete && !useSaved) {
      _setMessage('请先完整填写三项密钥信息', error: true);
      return;
    }
    setState(() {
      _testing = true;
      _message = null;
    });
    try {
      final result = useSaved
          ? await _state.account.testSavedCredentials()
          : await _state.account.testCredentials(cred);
      _setMessage(result);
    } on OkxException catch (e) {
      _setMessage(e.message, error: true);
    } catch (e) {
      _setMessage(describeOkxError(e, prefix: '连接失败'), error: true);
    } finally {
      if (mounted) setState(() => _testing = false);
    }
  }

  void _wipeFields() {
    _keyController.clear();
    _secretController.clear();
    _passController.clear();
  }

  Future<void> _save() async {
    final cred = _collect();
    if (!cred.isComplete) {
      _setMessage('请完整填写 API Key、Secret Key 与 Passphrase', error: true);
      return;
    }
    setState(() {
      _saving = true;
      _message = null;
    });
    try {
      await _settings.saveCredentials(cred);
      final result = await _state.account.testCredentials(cred);
      // Plaintext outlives the save only for the connection test above.
      _wipeFields();
      _setMessage('已 AES-256 加密保存 · $result');
      if (mounted) {
        OrbitToast.show(context, 'API 密钥已加密保存，正在同步账户');
      }
      await _state.account.refresh();
    } on OkxException catch (e) {
      _setMessage(e.message, error: true);
      if (mounted) OrbitToast.show(context, e.message, error: true);
    } catch (e) {
      _setMessage(describeOkxError(e, prefix: '保存失败'), error: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _clear() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          '移除 API 密钥',
          style: OrbitText.style(18, weight: FontWeight.w700),
        ),
        content: Text(
          '移除后无法查看资产与下单，行情仍然可用。确定继续吗？',
          style: OrbitText.style(12.5, color: OrbitColors.dim, height: 1.5),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(
              '取消',
              style: OrbitText.style(12, color: OrbitColors.dim),
            ),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(
              '移除',
              style: OrbitText.style(12, color: OrbitColors.redInk),
            ),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    await _settings.clearCredentials();
    _keyController.clear();
    _secretController.clear();
    _passController.clear();
    _setMessage('API 密钥已从本机移除');
    if (mounted) OrbitToast.show(context, 'API 密钥已移除');
  }

  Future<void> _togglePasswordMode(bool enable) async {
    try {
      if (enable) {
        final pattern = await askPattern(
          context,
          title: '设置解锁手势',
          subtitle: '抬手即完成，至少连接 4 个点。手势比文本密码容易记忆，强度也更低，忘记后只能重新绑定 API。',
          confirm: true,
        );
        if (pattern == null) return;
        await _settings.enableUnlockPassword(patternSecret(pattern));
        if (mounted) OrbitToast.show(context, '解锁手势已开启，下次启动生效');
      } else {
        final pattern = await askPattern(
          context,
          title: '关闭手势解锁',
          subtitle: '画出当前手势以确认关闭',
        );
        if (pattern == null) return;
        await _settings.disableUnlockPassword(patternSecret(pattern));
        if (mounted) OrbitToast.show(context, '解锁手势已关闭');
      }
    } on OkxException catch (e) {
      if (mounted) OrbitToast.show(context, e.message, error: true);
    } catch (e) {
      if (mounted) {
        OrbitToast.show(
          context,
          describeOkxError(e, prefix: '操作失败'),
          error: true,
        );
      }
    }
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.transparent,
      body: OrbitBackground(
        child: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 560),
              child: ListView(
                padding: const EdgeInsets.fromLTRB(8, 8, 8, 34),
                children: [
                  Row(
                    children: [
                      GlassIconButton(
                        icon: Icons.arrow_back_ios_new_rounded,
                        size: 36,
                        onTap: () => Navigator.of(context).pop(),
                      ),
                      const SizedBox(width: 12),
                      Text('设置', style: OrbitText.title),
                      const Spacer(),
                      AnimatedBuilder(
                        animation: _settings,
                        builder: (context, _) => GlassChip(
                          label: _settings.hasCredentials ? '密钥已绑定' : '未绑定',
                          color: _settings.hasCredentials
                              ? OrbitColors.greenInk
                              : OrbitColors.mute,
                          active: true,
                          icon: Icons.circle,
                          fontSize: 9.5,
                          padding: const EdgeInsets.fromLTRB(7, 5, 9, 5),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 22),

                  AnimatedBuilder(
                    animation: _settings,
                    builder: (context, _) => Column(
                      children: [
                        const SectionHeader(title: '外观'),
                        GlassPanel(
                          padding: const EdgeInsets.fromLTRB(16, 12, 12, 12),
                          child: Row(
                            children: [
                              Text(
                                '主题',
                                style: OrbitText.style(
                                  12,
                                  weight: FontWeight.w600,
                                ),
                              ),
                              const Spacer(),
                              SizedBox(
                                width: 150,
                                child: GlassSegmented(
                                  labels: const ['白色', '黑色'],
                                  index: _settings.isNight ? 1 : 0,
                                  height: 34,
                                  fontSize: 11.5,
                                  onChanged: (i) => _settings.setSkin(
                                    i == 1 ? OrbitSkin.carbon : OrbitSkin.paper,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 22),

                  AnimatedBuilder(
                    animation: _settings,
                    builder: (context, _) => _FoldSection(
                      title: 'OKX API 连接',
                      trailingLabel: _settings.nodeLabel,
                      initiallyOpen: true,
                      child: GlassPanel(
                        padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
                        radius: 24,
                        glowColor: OrbitColors.aquaInk,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Container(
                                  width: 34,
                                  height: 34,
                                  decoration: BoxDecoration(
                                    gradient: OrbitGrad.accent,
                                  ),
                                  child: Icon(
                                    Icons.vpn_key_rounded,
                                    size: 17,
                                    color: OrbitColors.isNight
                                        ? const Color(0xFF04141A)
                                        : Colors.white,
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        'API 密钥',
                                        style: OrbitText.style(
                                          13,
                                          weight: FontWeight.w600,
                                        ),
                                      ),
                                      Text(
                                        '在 OKX 后台 → API → 创建 API Key',
                                        style: OrbitText.style(
                                          9.5,
                                          color: OrbitColors.mute,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                if (_settings.simulated)
                                  GlowBadge(
                                    label: '模拟盘',
                                    color: OrbitColors.amberInk,
                                  ),
                              ],
                            ),
                            const SizedBox(height: 18),
                            AnimatedBuilder(
                              animation: _settings,
                              builder: (context, _) {
                                final masked = _settings.maskedKey;
                                if (masked == null) {
                                  return const SizedBox.shrink();
                                }
                                return Container(
                                  margin: const EdgeInsets.only(bottom: 14),
                                  padding: const EdgeInsets.fromLTRB(
                                    11,
                                    9,
                                    11,
                                    9,
                                  ),
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.zero,
                                    color: OrbitColors.greenInk.withValues(
                                      alpha: 0.07,
                                    ),
                                    border: Border.all(
                                      color: OrbitColors.greenInk.withValues(
                                        alpha: 0.22,
                                      ),
                                    ),
                                  ),
                                  child: Row(
                                    children: [
                                      Icon(
                                        Icons.enhanced_encryption_rounded,
                                        size: 14,
                                        color: OrbitColors.greenInk,
                                      ),
                                      const SizedBox(width: 7),
                                      Expanded(
                                        child: Text(
                                          '已绑定 $masked · AES-256 加密存储\n重新填写并保存会覆盖当前密钥',
                                          style: OrbitText.style(
                                            10,
                                            color: OrbitColors.greenInk,
                                            height: 1.5,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                );
                              },
                            ),
                            GlassField(
                              controller: _keyController,
                              label: 'API KEY',
                              hint: '例如 7a3f…',
                              styleSize: 13,
                              onChanged: (_) => _setMessage(null),
                              trailing: _EyeToggle(
                                visible: _showKey,
                                onTap: () =>
                                    setState(() => _showKey = !_showKey),
                              ),
                              obscure: !_showKey,
                            ),
                            const SizedBox(height: 12),
                            GlassField(
                              controller: _secretController,
                              label: 'SECRET KEY',
                              hint: 'API Secret，仅保存在本机',
                              styleSize: 13,
                              onChanged: (_) => _setMessage(null),
                              trailing: _EyeToggle(
                                visible: _showSecret,
                                onTap: () =>
                                    setState(() => _showSecret = !_showSecret),
                              ),
                              obscure: !_showSecret,
                            ),
                            const SizedBox(height: 12),
                            GlassField(
                              controller: _passController,
                              label: 'PASSPHRASE',
                              hint: 'API 密码（非登录密码）',
                              styleSize: 13,
                              onChanged: (_) => _setMessage(null),
                              trailing: _EyeToggle(
                                visible: _showPass,
                                onTap: () =>
                                    setState(() => _showPass = !_showPass),
                              ),
                              obscure: !_showPass,
                            ),

                            const SizedBox(height: 18),
                            Text(
                              'API 节点',
                              style: OrbitText.style(
                                10.5,
                                color: OrbitColors.dim,
                                letterSpacing: 0.5,
                              ),
                            ),
                            const SizedBox(height: 7),
                            AnimatedBuilder(
                              animation: _settings,
                              builder: (context, _) => GlassSegmented(
                                labels: const ['OKX 主站', 'OKX 备用域名'],
                                index: _settings.host == SettingsStore.hostAlt
                                    ? 1
                                    : 0,
                                onChanged: (i) => _settings.setHost(
                                  i == 0
                                      ? SettingsStore.hostPrimary
                                      : SettingsStore.hostAlt,
                                ),
                                height: 38,
                                fontSize: 11.5,
                              ),
                            ),
                            const SizedBox(height: 7),
                            Text(
                              '两个都是 OKX 官方域名（www.okx.com / okx.com）。主站域名解析异常时可切换备用域名。',
                              style: OrbitText.style(
                                9.5,
                                color: OrbitColors.mute,
                                height: 1.4,
                              ),
                            ),

                            const SizedBox(height: 16),
                            Divider(height: 1, color: OrbitColors.line),
                            const SizedBox(height: 14),
                            Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        '网络代理',
                                        style: OrbitText.style(
                                          12,
                                          weight: FontWeight.w600,
                                        ),
                                      ),
                                      AnimatedBuilder(
                                        animation: _settings,
                                        builder: (context, _) => Text(
                                          '当前：${_settings.proxyLabel}',
                                          style: OrbitText.style(
                                            9.5,
                                            color:
                                                _settings.effectiveProxy == null
                                                ? OrbitColors.mute
                                                : OrbitColors.aquaInk,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                AnimatedBuilder(
                                  animation: _settings,
                                  builder: (context, _) => GlassSwitch(
                                    value: _settings.followSystemProxy,
                                    onChanged: (v) {
                                      _settings.setFollowSystemProxy(v);
                                      _setMessage(null);
                                    },
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 5),
                            Text(
                              '开启后自动读取 Windows / macOS 系统代理（如 Clash），用于访问 OKX。手动代理会覆盖自动配置。',
                              style: OrbitText.style(
                                9.5,
                                color: OrbitColors.mute,
                                height: 1.45,
                              ),
                            ),
                            const SizedBox(height: 10),
                            GlassField(
                              controller: _proxyController,
                              label: 'MANUAL PROXY',
                              hint: '留空自动，例如 127.0.0.1:7890',
                              styleSize: 12,
                              height: 46,
                              onChanged: (_) => _setMessage(null),
                              trailing: GestureDetector(
                                onTap: () {
                                  _settings.setManualProxy(
                                    _proxyController.text,
                                  );
                                  _setMessage(
                                    _proxyController.text.trim().isEmpty
                                        ? '已恢复系统代理设置'
                                        : '代理已应用，正在重新连接',
                                  );
                                },
                                child: Container(
                                  padding: const EdgeInsets.fromLTRB(
                                    9,
                                    5,
                                    9,
                                    5,
                                  ),
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.zero,
                                    color: OrbitColors.aquaInk.withValues(
                                      alpha: 0.12,
                                    ),
                                    border: Border.all(
                                      color: OrbitColors.aquaInk.withValues(
                                        alpha: 0.3,
                                      ),
                                    ),
                                  ),
                                  child: Text(
                                    '应用',
                                    style: OrbitText.style(
                                      10,
                                      weight: FontWeight.w600,
                                      color: OrbitColors.aquaInk,
                                    ),
                                  ),
                                ),
                              ),
                            ),

                            const SizedBox(height: 16),
                            Divider(height: 1, color: OrbitColors.line),
                            const SizedBox(height: 14),

                            Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        '模拟盘交易',
                                        style: OrbitText.style(
                                          12,
                                          weight: FontWeight.w600,
                                        ),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        '使用 OKX Demo Trading 密钥，订单不会进入实盘',
                                        style: OrbitText.style(
                                          9.5,
                                          color: OrbitColors.mute,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                AnimatedBuilder(
                                  animation: _settings,
                                  builder: (context, _) => GlassSwitch(
                                    value: _settings.simulated,
                                    activeColor: OrbitColors.amberInk,
                                    onChanged: (v) {
                                      _settings.setSimulated(v);
                                      _setMessage(null);
                                    },
                                  ),
                                ),
                              ],
                            ),

                            if (_message != null) ...[
                              const SizedBox(height: 14),
                              _MessageBar(
                                message: _message!,
                                error: _messageError,
                              ),
                            ],

                            const SizedBox(height: 16),
                            Row(
                              children: [
                                Expanded(
                                  child: GestureDetector(
                                    onTap: _testing ? null : _test,
                                    child: Container(
                                      height: 46,
                                      decoration: BoxDecoration(
                                        borderRadius: BorderRadius.zero,
                                        color: OrbitColors.line,
                                        border: Border.all(
                                          color: OrbitColors.aquaInk.withValues(
                                            alpha: 0.28,
                                          ),
                                        ),
                                      ),
                                      child: Center(
                                        child: _testing
                                            ? SizedBox(
                                                width: 16,
                                                height: 16,
                                                child:
                                                    CircularProgressIndicator(
                                                      strokeWidth: 2,
                                                      color: OrbitColors.aquaInk,
                                                    ),
                                              )
                                            : Text(
                                                '测试连接',
                                                style: OrbitText.style(
                                                  12.5,
                                                  weight: FontWeight.w600,
                                                  color: OrbitColors.aquaInk,
                                                ),
                                              ),
                                      ),
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  flex: 2,
                                  child: GlassButton(
                                    label: _saving ? '连接中…' : '保存并连接',
                                    height: 46,
                                    icon: _saving ? null : Icons.link_rounded,
                                    enabled: !_saving,
                                    fontSize: 13,
                                    onTap: _save,
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),

                  const SizedBox(height: 22),
                  _FoldSection(
                    title: '应用解锁手势',
                    initiallyOpen: true,
                    child: GlassPanel(
                      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
                      radius: 20,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                     Text(
                                      '启动时要求手势解锁',
                                      style: OrbitText.style(
                                        12,
                                        weight: FontWeight.w600,
                                      ),
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      '九宫格手势 + 设备信息派生密钥包裹主密钥',
                                      style: OrbitText.style(
                                        9.5,
                                        color: OrbitColors.mute,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              AnimatedBuilder(
                                animation: _settings,
                                builder: (context, _) => GlassSwitch(
                                  value: _settings.passwordMode,
                                  onChanged: (v) => _togglePasswordMode(v),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Text(
                            '开启后主密钥从系统安全容器移入手势包裹的密文，每次启动必须画出正确手势才能解密 API 密钥。忘记手势将无法恢复，只能重新绑定 API。',
                            style: OrbitText.style(
                              9.5,
                              color: OrbitColors.mute,
                              height: 1.5,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),

                  const SizedBox(height: 22),
                  _FoldSection(
                    title: '安全须知',
                    child: GlassPanel(
                      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
                      radius: 20,
                      child: Column(
                        children: const [
                          _SecurityRow(
                            icon: Icons.visibility_rounded,
                            title: '只授予必要权限',
                            detail: '创建 API Key 时仅勾选「读取」与「交易」，绝对不要开启「提币」。',
                          ),
                          _SecurityRow(
                            icon: Icons.public_rounded,
                            title: '绑定 IP 白名单',
                            detail: '将本机公网 IP 加入白名单；Orbit 的所有请求都由本机直接发往 OKX。',
                          ),
                          _SecurityRow(
                            icon: Icons.shield_rounded,
                            title: '密钥不离开设备',
                            detail:
                                'API 密钥经 PBKDF2 + AES-256-CBC 加密后存入本机 Hive，主密钥保存在系统安全容器（Android Keystore / Windows DPAPI）。明文仅在签名瞬间于内存解密，用后清零，不写任何日志。',
                          ),
                          _SecurityRow(
                            icon: Icons.warning_amber_rounded,
                            title: '自行承担交易风险',
                            detail: '合约交易具有高杠杆风险。Orbit 不提供投资建议，也不托管任何资金。',
                            last: true,
                          ),
                        ],
                      ),
                    ),
                  ),

                  const SizedBox(height: 22),
                  _FoldSection(
                    title: '关于 Orbit',
                    child: GlassPanel(
                      padding: const EdgeInsets.all(16),
                      radius: 20,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              const OrbitLogo(size: 42),
                              const SizedBox(width: 12),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Orbit · 1.0.0',
                                    style: OrbitText.style(
                                      13,
                                      weight: FontWeight.w700,
                                    ),
                                  ),
                                  const SizedBox(height: 3),
                                  Text(
                                    'API-native crypto exchange terminal',
                                    style: OrbitText.style(
                                      10,
                                      color: OrbitColors.mute,
                                    ),
                                  ),
                                ],
                              ),
                              const Spacer(),
                              GlowBadge(
                                label: 'BETA',
                                color: OrbitColors.violetInk,
                              ),
                            ],
                          ),
                          const SizedBox(height: 14),
                          Text(
                            'Orbit 是独立的第三方客户端，与 OKX 官方无隶属关系。所有行情与交易能力均来自 OKX 公开 API，用户需自行申请并保管 API 密钥。',
                            style: OrbitText.style(
                              10.5,
                              color: OrbitColors.dim,
                              height: 1.55,
                            ),
                          ),
                          if (_settings.hasCredentials) ...[
                            const SizedBox(height: 14),
                            Divider(height: 1, color: OrbitColors.line),
                            const SizedBox(height: 10),
                            GestureDetector(
                              onTap: _clear,
                              child: Row(
                                children: [
                                  Icon(
                                    Icons.delete_outline_rounded,
                                    size: 15,
                                    color: OrbitColors.redInk,
                                  ),
                                  const SizedBox(width: 6),
                                  Text(
                                    '移除本机 API 密钥',
                                    style: OrbitText.style(
                                      11,
                                      weight: FontWeight.w600,
                                      color: OrbitColors.redInk,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A settings block that folds away. The header stays a tap target, and the
/// body collapses to nothing instead of merely fading, so long pages stay
/// short without losing any control.
class _FoldSection extends StatefulWidget {
  const _FoldSection({
    required this.title,
    required this.child,
    this.trailingLabel,
    this.initiallyOpen = false,
  });

  final String title;
  final String? trailingLabel;
  final Widget child;
  final bool initiallyOpen;

  @override
  State<_FoldSection> createState() => _FoldSectionState();
}

class _FoldSectionState extends State<_FoldSection> {
  late bool _open = widget.initiallyOpen;

  void _toggle() {
    HapticFeedback.selectionClick();
    setState(() => _open = !_open);
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: _toggle,
          child: SectionHeader(
            title: widget.title,
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (widget.trailingLabel != null)
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: Text(
                      widget.trailingLabel!,
                      style: OrbitText.style(10, color: OrbitColors.muteOnDark),
                    ),
                  ),
                AnimatedRotation(
                  turns: _open ? 0.5 : 0,
                  duration: const Duration(milliseconds: 220),
                  curve: Curves.easeOutCubic,
                  child: Icon(
                    Icons.expand_more_rounded,
                    size: 17,
                    color: OrbitColors.mute,
                  ),
                ),
              ],
            ),
          ),
        ),
        AnimatedSize(
          duration: const Duration(milliseconds: 240),
          curve: Curves.easeOutCubic,
          alignment: Alignment.topCenter,
          child: _open
              ? widget.child
              : const SizedBox(width: double.infinity, height: 0),
        ),
      ],
    );
  }
}

class _EyeToggle extends StatelessWidget {
  const _EyeToggle({required this.visible, required this.onTap});

  final bool visible;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Icon(
        visible ? Icons.visibility_off_rounded : Icons.visibility_rounded,
        size: 17,
        color: OrbitColors.mute,
      ),
    );
  }
}

class _MessageBar extends StatelessWidget {
  const _MessageBar({required this.message, required this.error});

  final String message;
  final bool error;

  @override
  Widget build(BuildContext context) {
    final color = error ? OrbitColors.redInk : OrbitColors.greenInk;
    return Container(
      padding: const EdgeInsets.fromLTRB(10, 9, 10, 9),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.zero,
        color: color.withValues(alpha: 0.08),
        border: Border.all(color: color.withValues(alpha: 0.28)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            error
                ? Icons.error_outline_rounded
                : Icons.check_circle_outline_rounded,
            size: 14,
            color: color,
          ),
          const SizedBox(width: 7),
          Expanded(
            child: Text(
              message,
              style: OrbitText.style(10.5, color: color, height: 1.45),
            ),
          ),
        ],
      ),
    );
  }
}

class _SecurityRow extends StatelessWidget {
  const _SecurityRow({
    required this.icon,
    required this.title,
    required this.detail,
    this.last = false,
  });

  final IconData icon;
  final String title;
  final String detail;
  final bool last;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: last ? 0 : 14),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 28,
            height: 28,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.zero,
              color: OrbitColors.aquaInk.withValues(alpha: 0.08),
              border: Border.all(
                color: OrbitColors.aquaInk.withValues(alpha: 0.16),
              ),
            ),
            child: Icon(icon, size: 14, color: OrbitColors.aquaInk),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: OrbitText.style(11.5, weight: FontWeight.w600),
                ),
                const SizedBox(height: 3),
                Text(
                  detail,
                  style: OrbitText.style(
                    10,
                    color: OrbitColors.dim,
                    height: 1.5,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
