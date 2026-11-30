import 'package:flutter/material.dart';

import '../app_state.dart';
import '../core/background.dart';
import '../core/glass.dart';
import '../core/theme.dart';
import '../ui/glass/glass_nav_bar.dart';
import '../ui/glass/pattern_lock.dart';
import 'home/home_page.dart';
import 'markets/markets_page.dart';
import 'positions/positions_page.dart';
import 'trade/trade_page.dart';

const double orbitNavSpace = 104;

class OrbitShell extends StatefulWidget {
  const OrbitShell({super.key});

  @override
  State<OrbitShell> createState() => _OrbitShellState();
}

class _OrbitShellState extends State<OrbitShell> {
  @override
  Widget build(BuildContext context) {
    final state = OrbitScope.of(context);

    return Scaffold(
      backgroundColor: Colors.transparent,
      body: OrbitBackground(
        child: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 560),
              child: Stack(
                children: [
                  Positioned.fill(
                    child: IndexedStack(
                      index: state.tab,
                      children: const [
                        HomePage(),
                        PositionsPage(),
                        MarketsPage(),
                        TradePage(),
                      ],
                    ),
                  ),
                  Positioned(
                    left: 0,
                    right: 0,
                    bottom: 10,
                    child: Center(
                      heightFactor: 1,
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 384),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 14),
                          child: SizedBox(
                            height: 62,
                            child: GlassNavBar(
                              destinations: const [
                                GlassNavDestination(
                                  icon: Icons.donut_large_outlined,
                                  activeIcon: Icons.donut_large,
                                  label: '首页',
                                ),
                                GlassNavDestination(
                                  icon: Icons.account_balance_wallet_outlined,
                                  activeIcon: Icons.account_balance_wallet_rounded,
                                  label: '持仓',
                                ),
                                GlassNavDestination(
                                  icon: Icons.candlestick_chart_outlined,
                                  activeIcon: Icons.candlestick_chart_rounded,
                                  label: '行情',
                                ),
                                GlassNavDestination(
                                  icon: Icons.swap_vert_rounded,
                                  activeIcon: Icons.swap_vert_rounded,
                                  label: '交易',
                                ),
                              ],
                              selectedIndex: state.tab,
                              onSelected: state.setTab,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                  Positioned.fill(
                    child: IgnorePointer(
                      ignoring: state.booted,
                      child: AnimatedOpacity(
                        opacity: state.booted ? 0 : 1,
                        duration: const Duration(milliseconds: 650),
                        curve: Curves.easeOutCubic,
                        child: const _BootOverlay(),
                      ),
                    ),
                  ),
                  Positioned.fill(
                    child: AnimatedBuilder(
                      animation: state.settings,
                      builder: (context, _) {
                        if (!state.settings.locked) {
                          return const SizedBox.shrink();
                        }
                        return _LockOverlay(state: state);
                      },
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

class _BootOverlay extends StatefulWidget {
  const _BootOverlay();

  @override
  State<_BootOverlay> createState() => _BootOverlayState();
}

/// Full-screen unlock gate shown when the API vault is password-protected.
class _LockOverlay extends StatefulWidget {
  const _LockOverlay({required this.state});

  final OrbitState state;

  @override
  State<_LockOverlay> createState() => _LockOverlayState();
}

class _LockOverlayState extends State<_LockOverlay> {
  final _lockKey = GlobalKey<PatternLockState>();
  bool _busy = false;
  int _attempts = 0;
  String? _error;

  Future<void> _unlock(List<int> pattern) async {
    if (_busy) return;
    _attempt(patternSecret(pattern));
  }

  /// Same path as the gesture, kept for wallets locked with the old text
  /// password so an upgrade does not strand the stored credentials.
  Future<void> _unlockWithPassword() async {
    if (_busy) return;
    final controller = TextEditingController();
    final value = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: OrbitColors.paper,
        title: Text('用原密码解锁', style: OrbitText.style(15, weight: FontWeight.w700)),
        content: TextField(
          controller: controller,
          autofocus: true,
          obscureText: true,
          style: OrbitText.style(13, color: OrbitColors.ink),
          decoration: InputDecoration(hintText: '升级前设置的应用密码'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text('取消', style: OrbitText.style(12, color: OrbitColors.dim)),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, controller.text),
            child: Text('解锁', style: OrbitText.style(12, color: OrbitColors.aquaInk)),
          ),
        ],
      ),
    );
    if (value == null || value.isEmpty) return;
    _attempt(value);
  }

  Future<void> _attempt(String secret) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.state.settings.unlock(secret);
    } catch (_) {
      _attempts++;
      if (mounted) {
        setState(() {
          _error = _attempts >= 3
              ? '手势错误，已连续 $_attempts 次'
              : '手势错误，请重试';
        });
        _lockKey.currentState?.reset();
      }
      // Small progressive delay so blind guessing is not free.
      await Future<void>.delayed(
        Duration(milliseconds: 300 * _attempts * _attempts),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _resetVault() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: OrbitColors.paper,
        title: Text('清空本机密钥？', style: OrbitText.style(15, weight: FontWeight.w700)),
        content: Text(
          '这会删除本机保存的 API 密钥，之后需要在设置里重新绑定。已经记不得手势或旧密码时，这是唯一的出路。',
          style: OrbitText.style(12, color: OrbitColors.inkDim, height: 1.5),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text('取消', style: OrbitText.style(12, color: OrbitColors.dim)),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text('清空', style: OrbitText.style(12, color: OrbitColors.redInk)),
          ),
        ],
      ),
    );
    if (ok != true) return;
    await widget.state.settings.clearCredentials();
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      color: OrbitColors.bg.withValues(alpha: 0.97),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 340),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 24),
            child: GlassPanel(
              padding: const EdgeInsets.fromLTRB(20, 24, 20, 16),
              glowColor: OrbitColors.violetInk,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const OrbitLogo(size: 56),
                  const SizedBox(height: 14),
                  Text(
                    'Orbit 已锁定',
                    style: OrbitText.style(17, weight: FontWeight.w800),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    '画出解锁手势以解密本机 API 密钥',
                    style: OrbitText.style(10.5, color: OrbitColors.dim),
                  ),
                  const SizedBox(height: 8),
                  PatternLock(
                    key: _lockKey,
                    size: 250,
                    error: _error != null,
                    onCompleted: _unlock,
                  ),
                  const SizedBox(height: 4),
                  Text(
                    _busy ? '解密中…' : (_error ?? '连接至少 4 个点，抬手即完成'),
                    style: OrbitText.style(
                      10.5,
                      color: _error != null ? OrbitColors.redInk : OrbitColors.mute,
                    ),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      GestureDetector(
                        onTap: _busy ? null : _unlockWithPassword,
                        child: Text(
                          '用原密码解锁',
                          style: OrbitText.style(10.5, color: OrbitColors.aquaInk),
                        ),
                      ),
                      const SizedBox(width: 16),
                      GestureDetector(
                        onTap: _busy ? null : _resetVault,
                        child: Text(
                          '重置本机密钥',
                          style: OrbitText.style(10.5, color: OrbitColors.mute),
                        ),
                      ),
                    ],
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

class _BootOverlayState extends State<_BootOverlay>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(seconds: 4),
  )..repeat();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // The boot canvas is a full-screen fade, not a glass pane: keep it as a
    // quiet scrim so the only blurred surfaces in the app are LiquidGlass ones.
    return ClipRect(
      child: Container(
        color: OrbitColors.bg.withValues(alpha: 0.94),
        child: Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                AnimatedBuilder(
                  animation: _c,
                  builder: (context, _) {
                    final t = _c.value * 2 * 3.1415926;
                    return Transform.scale(
                      scale: 1 + 0.035 * (1 + (t % 3.1415926) / 3.1415926 - 0.5),
                      child: OrbitLogo(size: 104),
                    );
                  },
                ),
                const SizedBox(height: 26),
                Text(
                  'ORBIT',
                  style: OrbitText.style(
                    30,
                    weight: FontWeight.w700,
                    letterSpacing: 12,
                    color: OrbitColors.text,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  'API TRADING TERMINAL',
                  style: OrbitText.style(
                    10,
                    weight: FontWeight.w500,
                    letterSpacing: 4.2,
                    color: OrbitColors.aquaInk.withValues(alpha: 0.6),
                  ),
                ),
                const SizedBox(height: 52),
                const OrbitLoader(size: 32),
                const SizedBox(height: 16),
                Text(
                  '正在接入 OKX 全市场行情',
                  style: OrbitText.style(
                    12,
                    color: OrbitColors.dim.withValues(alpha: 0.8),
                    letterSpacing: 1,
                  ),
                ),
              ],
            ),
          ),
        ),
    );
  }
}
