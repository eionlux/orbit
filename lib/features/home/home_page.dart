import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../app_state.dart';
import '../../core/background.dart';
import '../../core/format.dart';
import '../../core/glass.dart';
import '../../core/theme.dart';
import '../../data/account_store.dart';
import '../../data/models.dart';
import '../../data/settings_store.dart';
import '../markets/market_detail_page.dart';
import '../markets/sparkline.dart';
import '../settings/settings_page.dart';
import '../shell.dart';

class HomePage extends StatefulWidget {
  const HomePage({super.key});

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  bool _hideSmall = true;

  Future<void> _refresh(OrbitState state) async {
    await Future.wait([
      state.market.refreshTickers(silent: false),
      state.account.refresh(),
    ]);
  }

  void _openSettings() {
    Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => const SettingsPage()),
    );
  }

  @override
  Widget build(BuildContext context) {
    final state = OrbitScope.of(context);

    return AnimatedBuilder(
      animation: Listenable.merge([
        state.account,
        state.market,
        state.settings,
      ]),
      builder: (context, _) {
        final account = state.account;
        final settings = state.settings;
        final hasKeys = settings.hasCredentials;

        return RefreshIndicator(
          color: OrbitColors.aquaInk,
          backgroundColor: OrbitColors.surface,
          onRefresh: () => _refresh(state),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(8, 8, 8, orbitNavSpace),
            physics: const AlwaysScrollableScrollPhysics(
              parent: BouncingScrollPhysics(),
            ),
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 8),
                child: _HomeHeader(
                  state: state,
                  onSettings: _openSettings,
                  onRefresh: () => _refresh(state),
                ),
              ),
              const SizedBox(height: 16),
              if (!hasKeys)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                  child: _OnboardingCard(onBind: _openSettings),
                )
              else ...[
                _HeroCard(
                  account: account,
                  settings: settings,
                  onOpenSettings: _openSettings,
                ),
                const SizedBox(height: 10),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                  child: _QuickActions(
                    onTrade: () => state.openTrade(
                      instId: state.market.ready ? 'BTC-USDT' : 'BTC-USDT',
                      type: InstType.spot,
                    ),
                    onMarkets: () => state.setTab(2),
                    onSettings: _openSettings,
                  ),
                ),
                if (account.error != null) ...[
                  const SizedBox(height: 12),
                  _SyncErrorCard(
                    message: account.error!,
                    onRetry: () => account.refresh(),
                    onSettings: _openSettings,
                  ),
                ],
              ],
              const SizedBox(height: 22),
              SectionHeader(
                title: '市场脉搏',
                trailing: GestureDetector(
                  onTap: () => state.setTab(2),
                  child: Row(
                    children: [
                      Text(
                        '全部行情',
                        style: OrbitText.style(11, color: OrbitColors.aquaInk),
                      ),
                      const SizedBox(width: 2),
                      Icon(
                        Icons.chevron_right_rounded,
                        size: 15,
                        color: OrbitColors.aquaInk,
                      ),
                    ],
                  ),
                ),
              ),
              _MarketPulse(state: state),
              if (hasKeys) ...[
                const SizedBox(height: 22),
                _SectionHeaderWithToggle(
                  title: '资产分布',
                  hideSmall: _hideSmall,
                  onToggle: () => setState(() => _hideSmall = !_hideSmall),
                ),
                _AllocationCard(
                  account: account,
                  hideSmall: _hideSmall,
                  hideBalances: settings.hideBalances,
                ),
                const SizedBox(height: 22),
                _BalancesSection(
                  account: account,
                  hideSmall: _hideSmall,
                  hideBalances: settings.hideBalances,
                ),
                if (account.positions.isNotEmpty) ...[
                  const SizedBox(height: 22),
                  SectionHeader(
                    title: '合约持仓',
                    trailing: Text(
                      '${account.positions.length} 个仓位',
                      style: OrbitText.style(10.5, color: OrbitColors.muteOnDark),
                    ),
                  ),
                  _PositionsCard(
                    account: account,
                    onTap: (p) {
                      final type = p.instType == 'SWAP'
                          ? InstType.swap
                          : InstType.spot;
                      state.openTrade(
                        instId: p.instId,
                        type: type,
                        margin: p.instType == 'MARGIN',
                      );
                    },
                  ),
                ],
                if (account.orders.isNotEmpty) ...[
                  const SizedBox(height: 22),
                  SectionHeader(
                    title: '当前委托',
                    trailing: GestureDetector(
                      onTap: () => state.setTab(3),
                      child: Text(
                        '去交易页',
                        style: OrbitText.style(10.5, color: OrbitColors.aquaInk),
                      ),
                    ),
                  ),
                  _OrdersCard(account: account),
                ],
                if (account.fills.isNotEmpty) ...[
                  const SizedBox(height: 22),
                  const SectionHeader(title: '最近成交'),
                  _FillsCard(account: account),
                ],
              ],
              const SizedBox(height: 28),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 24),
                child: Text(
                  'Orbit 是第三方 OKX API 客户端，不托管任何资产。\n行情数据来自 OKX，交易指令由本机签名后直发 OKX。',
                  textAlign: TextAlign.center,
                  style: OrbitText.style(
                    10,
                    color: OrbitColors.mute.withValues(alpha: 0.9),
                    height: 1.6,
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _HomeHeader extends StatelessWidget {
  const _HomeHeader({
    required this.state,
    required this.onSettings,
    required this.onRefresh,
  });

  final OrbitState state;
  final VoidCallback onSettings;
  final VoidCallback onRefresh;

  @override
  Widget build(BuildContext context) {
    final settings = state.settings;
    final account = state.account;
    final market = state.market;

    final String statusText;
    final Color statusColor;
    if (!settings.hasCredentials) {
      statusText = '未绑定';
      statusColor = OrbitColors.mute;
    } else if (account.error != null) {
      statusText = '连接异常';
      statusColor = OrbitColors.redInk;
    } else if (account.snapshot == null) {
      statusText = '连接中';
      statusColor = OrbitColors.amberInk;
    } else {
      statusText = settings.simulated ? '模拟盘' : '已连接';
      statusColor = settings.simulated ? OrbitColors.amberInk : OrbitColors.greenInk;
    }

    return Row(
      children: [
        const OrbitLogo(size: 34),
        const SizedBox(width: 10),
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'ORBIT',
              style: OrbitText.style(
                21,
                weight: FontWeight.w700,
                letterSpacing: 5.2,
                height: 1,
              ),
            ),
            const SizedBox(height: 5),
            Text(
              'API TRADING TERMINAL',
              style: OrbitText.style(
                8.5,
                color: OrbitColors.dimOnDark.withValues(alpha: 0.75),
                letterSpacing: 2.4,
              ),
            ),
          ],
        ),
        const Spacer(),
        GlassChip(
          label: statusText,
          color: statusColor,
          active: true,
          icon: Icons.circle,
          fontSize: 9.5,
          padding: const EdgeInsets.fromLTRB(6, 5, 8, 5),
        ),
        const SizedBox(width: 6),
        GlassIconButton(
          icon: Icons.refresh_rounded,
          size: 34,
          onTap: () {
            onRefresh();
            market.refreshTickers(silent: false);
          },
        ),
        const SizedBox(width: 6),
        GlassIconButton(
          icon: Icons.tune_rounded,
          size: 34,
          onTap: onSettings,
        ),
      ],
    );
  }
}

class _OnboardingCard extends StatelessWidget {
  const _OnboardingCard({required this.onBind});

  final VoidCallback onBind;

  @override
  Widget build(BuildContext context) {
    return GlassPanel(
      padding: const EdgeInsets.fromLTRB(20, 22, 20, 20),
      radius: 26,
      glowColor: OrbitColors.aquaInk,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 46,
                height: 46,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: OrbitGrad.accent,
                  boxShadow: [
                    BoxShadow(
                      color: OrbitColors.aquaInk.withValues(alpha: 0.35),
                      blurRadius: 22,
                      spreadRadius: -4,
                    ),
                  ],
                ),
                child: Icon(
                  Icons.key_rounded,
                  color: OrbitColors.isNight
                      ? const Color(0xFF04141A)
                      : Colors.white,
                  size: 22,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('连接你的 OKX 账户', style: OrbitText.style(19, weight: FontWeight.w700)),
                    const SizedBox(height: 3),
                    Text(
                      '只需 API 密钥，不需要注册 Orbit 账号',
                      style: OrbitText.style(11.5, color: OrbitColors.dim),
                    ),
                  ],
                ),
              ),
              const GlassChip(
                label: 'API KEY',
                active: true,
                fontSize: 9,
                padding: EdgeInsets.symmetric(horizontal: 7, vertical: 4),
              ),
            ],
          ),
          const SizedBox(height: 18),
          _StepRow(
            index: 1,
            title: '在 OKX 创建 API Key',
            subtitle: '权限勾选「读取」与「交易」，不要开启提币',
          ),
          const SizedBox(height: 10),
          _StepRow(
            index: 2,
            title: '建议配置 IP 白名单',
            subtitle: '仅允许本机 IP，进一步降低密钥泄露风险',
          ),
          const SizedBox(height: 10),
          const _StepRow(
            index: 3,
            title: '填入 Key / Secret / Passphrase',
            subtitle: '密钥使用系统安全存储，不上传任何服务器',
          ),
          const SizedBox(height: 20),
          GlassButton(
            label: '绑定 API 密钥',
            icon: Icons.link_rounded,
            onTap: onBind,
            height: 48,
          ),
          const SizedBox(height: 12),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                Icons.lock_outline_rounded,
                size: 12,
                color: OrbitColors.mute.withValues(alpha: 0.9),
              ),
              const SizedBox(width: 5),
              Text(
                '本地签名 · 不托管资产 · 可随时撤销',
                style: OrbitText.style(9.5, color: OrbitColors.mute, letterSpacing: 0.3),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _StepRow extends StatelessWidget {
  const _StepRow({
    required this.index,
    required this.title,
    required this.subtitle,
  });

  final int index;
  final String title;
  final String subtitle;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 20,
          height: 20,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: OrbitColors.line,
            border: Border.all(color: OrbitColors.aquaInk.withValues(alpha: 0.25)),
          ),
          child: Center(
            child: Text(
              '$index',
              style: OrbitText.style(
                9.5,
                weight: FontWeight.w700,
                color: OrbitColors.aquaInk,
              ),
            ),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(title, style: OrbitText.style(12.5, weight: FontWeight.w600)),
              const SizedBox(height: 2),
              Text(
                subtitle,
                style: OrbitText.style(10.5, color: OrbitColors.dim, height: 1.4),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _HeroCard extends StatelessWidget {
  const _HeroCard({
    required this.account,
    required this.settings,
    required this.onOpenSettings,
  });

  final AccountStore account;
  final SettingsStore settings;
  final VoidCallback onOpenSettings;

  @override
  Widget build(BuildContext context) {
    final total = account.totalEquity > 0
        ? account.totalEquity
        : (account.snapshot?.spotValue ?? 0);
    final pnl = account.pnl24h;
    final pct = account.pnlPct24h;
    final hide = settings.hideBalances;
    final available = account.availableOf('USDT');

    return GlassPanel(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
      radius: 26,
      blur: 26,
      fillOpacity: 0.08,
      glowColor: OrbitColors.violetInk,
      child: Stack(
        children: [
          Positioned(
            right: -38,
            top: -42,
            child: OrbitRings(
              size: 200,
              color: OrbitColors.aquaInk,
              opacity: 0.16,
            ),
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Text(
                    '总资产估值',
                    style: OrbitText.style(
                      11.5,
                      color: OrbitColors.dim,
                      letterSpacing: 0.8,
                    ),
                  ),
                  const SizedBox(width: 8),
                  if (account.snapshot != null)
                    StatusDot(
                      color: settings.simulated ? OrbitColors.amberInk : OrbitColors.greenInk,
                      size: 5,
                    ),
                  const Spacer(),
                  if (settings.simulated)
                    Padding(
                      padding: EdgeInsets.only(right: 6),
                      child: GlowBadge(label: 'DEMO', color: OrbitColors.amberInk),
                    ),
                  GlassIconButton(
                    icon: hide
                        ? Icons.visibility_off_rounded
                        : Icons.visibility_rounded,
                    size: 30,
                    onTap: () => settings.setHideBalances(!hide),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Padding(
                    padding: const EdgeInsets.only(bottom: 5),
                    child: Text(
                      '\$',
                      style: OrbitText.style(
                        22,
                        weight: FontWeight.w500,
                        color: OrbitColors.aquaInk.withValues(alpha: 0.9),
                      ),
                    ),
                  ),
                  const SizedBox(width: 3),
                  Flexible(
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: Alignment.centerLeft,
                      child: Text(
                        hide ? '••••••' : Fmt.price(total, decimals: 2),
                        style: OrbitText.display.copyWith(
                          fontSize: 38,
                          shadows: [
                            Shadow(
                              color: OrbitColors.aquaInk.withValues(alpha: 0.22),
                              blurRadius: 24,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 9),
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.fromLTRB(7, 4, 9, 4),
                    decoration: BoxDecoration(
                      color: OrbitColors.change(pnl).withValues(alpha: 0.10),
                      borderRadius: BorderRadius.zero,
                      border: Border.all(
                        color: OrbitColors.change(pnl).withValues(alpha: 0.25),
                      ),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          pnl >= 0
                              ? Icons.trending_up_rounded
                              : Icons.trending_down_rounded,
                          size: 13,
                          color: OrbitColors.change(pnl),
                        ),
                        const SizedBox(width: 4),
                        Text(
                          hide
                              ? '•••'
                              : '${Fmt.pct(pct)}  ${Fmt.signed(pnl)}',
                          style: OrbitText.style(
                            11,
                            weight: FontWeight.w600,
                            color: OrbitColors.change(pnl),
                            tabular: true,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 7),
                  Text(
                    '24h 估算',
                    style: OrbitText.style(9.5, color: OrbitColors.mute),
                  ),
                  const Spacer(),
                  Text(
                    '${account.snapshot?.details.length ?? 0} 项资产',
                    style: OrbitText.style(9.5, color: OrbitColors.mute),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              Container(height: 1, color: OrbitColors.line),
              const SizedBox(height: 12),
              Row(
                children: [
                  _MiniStat(
                    label: '可用 USDT',
                    value: hide ? '••••' : Fmt.price(available, decimals: 2),
                  ),
                  _MiniStat(
                    label: '账户模式',
                    value: account.acctLvLabel,
                    small: true,
                  ),
                  _MiniStat(
                    label: '同步',
                    value: account.updatedLabel,
                    small: true,
                    alignEnd: true,
                  ),
                ],
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _MiniStat extends StatelessWidget {
  const _MiniStat({
    required this.label,
    required this.value,
    this.small = false,
    this.alignEnd = false,
  });

  final String label;
  final String value;
  final bool small;
  final bool alignEnd;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Column(
        crossAxisAlignment:
            alignEnd ? CrossAxisAlignment.end : CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: OrbitText.style(9.5, color: OrbitColors.mute, letterSpacing: 0.4),
          ),
          const SizedBox(height: 3),
          Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: OrbitText.style(
              small ? 10.5 : 13,
              weight: FontWeight.w600,
              color: small ? OrbitColors.inkDim : OrbitColors.ink,
              tabular: !small,
            ),
          ),
        ],
      ),
    );
  }
}

class _QuickActions extends StatelessWidget {
  const _QuickActions({
    required this.onTrade,
    required this.onMarkets,
    required this.onSettings,
  });

  final VoidCallback onTrade;
  final VoidCallback onMarkets;
  final VoidCallback onSettings;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        _ActionButton(
          icon: Icons.bolt_rounded,
          label: '快捷交易',
          color: OrbitColors.aquaInk,
          onTap: onTrade,
        ),
        const SizedBox(width: 8),
        _ActionButton(
          icon: Icons.candlestick_chart_rounded,
          label: '全市场行情',
          color: OrbitColors.violetInk,
          onTap: onMarkets,
        ),
        const SizedBox(width: 8),
        _ActionButton(
          icon: Icons.key_rounded,
          label: 'API 密钥',
          color: OrbitColors.pinkInk,
          onTap: onSettings,
        ),
      ],
    );
  }
}

class _ActionButton extends StatelessWidget {
  const _ActionButton({
    required this.icon,
    required this.label,
    required this.color,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final Color color;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Pressable(
        onTap: onTap,
        child: Container(
          height: 40,
          decoration: BoxDecoration(
            color: OrbitColors.paper,
            border: Border(
              bottom: BorderSide(color: OrbitColors.paperLine, width: 0.5),
            ),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.24),
                blurRadius: 14,
                offset: const Offset(0, 6),
              ),
            ],
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 14, color: OrbitColors.onPaper(color)),
              const SizedBox(width: 5),
              Text(
                label,
                style: OrbitText.style(10.5, color: OrbitColors.inkDim),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SyncErrorCard extends StatelessWidget {
  const _SyncErrorCard({
    required this.message,
    required this.onRetry,
    required this.onSettings,
  });

  final String message;
  final VoidCallback onRetry;
  final VoidCallback onSettings;

  @override
  Widget build(BuildContext context) {
    return GlassPanel(
      padding: const EdgeInsets.all(14),
      radius: 18,
      borderOpacity: 0.2,
      child: Row(
        children: [
          Icon(Icons.wifi_off_rounded, color: OrbitColors.redInk, size: 18),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              message,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: OrbitText.style(11, color: OrbitColors.dim, height: 1.4),
            ),
          ),
          TextButton(
            onPressed: onSettings,
            style: TextButton.styleFrom(
              foregroundColor: OrbitColors.aquaInk,
              padding: const EdgeInsets.symmetric(horizontal: 8),
              minimumSize: const Size(0, 30),
            ),
            child: Text('检查密钥', style: OrbitText.style(10.5, color: OrbitColors.aquaInk)),
          ),
          TextButton(
            onPressed: onRetry,
            style: TextButton.styleFrom(
              foregroundColor: OrbitColors.ink,
              padding: const EdgeInsets.symmetric(horizontal: 8),
              minimumSize: const Size(0, 30),
            ),
            child: Text('重试', style: OrbitText.style(10.5, weight: FontWeight.w600)),
          ),
        ],
      ),
    );
  }
}

class _MarketPulse extends StatelessWidget {
  const _MarketPulse({required this.state});

  final OrbitState state;

  @override
  Widget build(BuildContext context) {
    final market = state.market;
    if (market.loading && !market.ready) {
      return const SizedBox(
        height: 112,
        child: Center(child: OrbitLoader(size: 26)),
      );
    }
    if (market.error != null && !market.ready) {
      return GlassPanel(
        padding: const EdgeInsets.all(16),
        radius: 18,
        child: Row(
          children: [
            Icon(Icons.cloud_off_rounded, color: OrbitColors.redInk, size: 18),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                market.error!,
                style: OrbitText.style(11, color: OrbitColors.dim),
              ),
            ),
          ],
        ),
      );
    }

    final majors = market.majorsOf(InstType.spot);
    if (majors.length < 4) {
      // Fall back to the highest-volume spot pairs before instruments settle.
      final fallback = market.listFor(InstType.spot, quote: 'USDT').take(6).toList();
      if (fallback.isEmpty) {
        return const SizedBox(height: 112);
      }
      return _PulseStrip(instruments: fallback, state: state);
    }
    return _PulseStrip(instruments: majors, state: state);
  }
}

class _PulseStrip extends StatelessWidget {
  const _PulseStrip({required this.instruments, required this.state});

  final List<Instrument> instruments;
  final OrbitState state;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 104,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        clipBehavior: Clip.none,
        padding: const EdgeInsets.symmetric(horizontal: 0),
        itemCount: instruments.length,
        separatorBuilder: (_, _) => const SizedBox(width: 9),
        itemBuilder: (context, i) {
          final ins = instruments[i];
          final ticker = state.market.tickerFor(ins.instId);
          final spark = state.market.spark(ins.instId)?.map((c) => c.close).toList();
          final up = (ticker?.changePct ?? 0) >= 0;
          return Pressable(
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => MarketDetailPage(
                  instId: ins.instId,
                  type: ins.type,
                ),
              ),
            ),
            child: Container(
              width: 142,
              padding: const EdgeInsets.fromLTRB(12, 11, 12, 10),
              decoration: BoxDecoration(
                color: OrbitColors.paper,
                border: Border(
                  bottom: BorderSide(color: OrbitColors.paperLine, width: 0.5),
                ),
                boxShadow: [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.26),
                    blurRadius: 18,
                    offset: const Offset(0, 8),
                  ),
                ],
              ),
              child: DefaultTextStyle.merge(
                style: TextStyle(color: OrbitColors.ink),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        CoinAvatar(symbol: ins.base, size: 20),
                        const SizedBox(width: 7),
                        Text(
                          ins.base,
                          style: OrbitText.style(12.5, weight: FontWeight.w700),
                        ),
                        const Spacer(),
                        Text(
                          'USDT',
                          style: OrbitText.style(8, color: OrbitColors.inkMute),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      ticker == null
                          ? '--'
                          : Fmt.price(ticker.last, decimals: ins.priceDecimals),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: OrbitText.style(
                        16,
                        weight: FontWeight.w700,
                        tabular: true,
                        letterSpacing: -0.3,
                      ),
                    ),
                    const Spacer(),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text(
                          ticker == null ? '--' : Fmt.pct(ticker.changePct),
                          style: OrbitText.style(
                            10,
                            weight: FontWeight.w600,
                            color: OrbitColors.change(ticker?.changePct ?? 0),
                            tabular: true,
                          ),
                        ),
                        const Spacer(),
                        Sparkline(
                          points: spark ?? const [],
                          color: up ? OrbitColors.greenInk : OrbitColors.redInk,
                          width: 42,
                          height: 20,
                          lineWidth: 1.1,
                          fill: false,
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class _SectionHeaderWithToggle extends StatelessWidget {
  const _SectionHeaderWithToggle({
    required this.title,
    required this.hideSmall,
    required this.onToggle,
  });

  final String title;
  final bool hideSmall;
  final VoidCallback onToggle;

  @override
  Widget build(BuildContext context) {
    return SectionHeader(
      title: title,
      trailing: GestureDetector(
        onTap: onToggle,
        child: Row(
          children: [
            AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              width: 22,
              height: 13,
              padding: const EdgeInsets.all(2),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.zero,
                color: hideSmall
                    ? OrbitColors.aquaInk.withValues(alpha: 0.16)
                    : const Color(0xFFDDE2EC),
              ),
              child: AnimatedAlign(
                duration: const Duration(milliseconds: 180),
                alignment: hideSmall
                    ? Alignment.centerRight
                    : Alignment.centerLeft,
                child: Container(
                  width: 9,
                  height: 9,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: hideSmall ? OrbitColors.aquaInk : OrbitColors.mute,
                  ),
                ),
              ),
            ),
            const SizedBox(width: 5),
            Text(
              '隐藏小额',
              style: OrbitText.style(9.5, color: OrbitColors.mute),
            ),
          ],
        ),
      ),
    );
  }
}

class _AllocationCard extends StatelessWidget {
  const _AllocationCard({
    required this.account,
    required this.hideSmall,
    required this.hideBalances,
  });

  final AccountStore account;
  final bool hideSmall;
  final bool hideBalances;

  static final _colors = [
    OrbitColors.aquaInk,
    OrbitColors.violetInk,
    OrbitColors.pinkInk,
    OrbitColors.amberInk,
    OrbitColors.blueInk,
    OrbitColors.greenInk,
  ];

  @override
  Widget build(BuildContext context) {
    final details = (account.snapshot?.details ?? const <BalanceEntry>[])
        .where((e) => e.value > (hideSmall ? 1 : 0))
        .toList();
    final total = details.fold(0.0, (s, e) => s + e.value);
    final top = details.take(4).toList();

    if (details.isEmpty) {
      return GlassPanel(
        padding: const EdgeInsets.all(18),
        radius: 20,
        child: Row(
          children: [
            Icon(Icons.pie_chart_outline_rounded, color: OrbitColors.mute, size: 18),
            const SizedBox(width: 10),
            Text(
              '账户暂无现货资产',
              style: OrbitText.style(11.5, color: OrbitColors.dim),
            ),
          ],
        ),
      );
    }

    return GlassPanel(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 14),
      radius: 20,
      child: Row(
        children: [
          SizedBox(
            width: 104,
            height: 104,
            child: CustomPaint(
              painter: _DonutPainter(
                values: details.map((e) => e.value).toList(),
                colors: _colors,
              ),
              child: Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      '${details.length}',
                      style: OrbitText.style(
                        19,
                        weight: FontWeight.w700,
                        tabular: true,
                        height: 1,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      '种资产',
                      style: OrbitText.style(8.5, color: OrbitColors.mute, letterSpacing: 0.5),
                    ),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(width: 18),
          Expanded(
            child: Column(
              children: [
                for (var i = 0; i < top.length; i++)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 3),
                    child: Row(
                      children: [
                        Container(
                          width: 7,
                          height: 7,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: _colors[i % _colors.length],
                            boxShadow: [
                              BoxShadow(
                                color: _colors[i % _colors.length].withValues(alpha: 0.4),
                                blurRadius: 6,
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 7),
                        Text(
                          top[i].ccy,
                          style: OrbitText.style(11, weight: FontWeight.w600),
                        ),
                        const Spacer(),
                        Text(
                          '${total > 0 ? (top[i].value / total * 100).toStringAsFixed(1) : '0'}%',
                          style: OrbitText.style(10, color: OrbitColors.dim, tabular: true),
                        ),
                        const SizedBox(width: 8),
                        SizedBox(
                          width: 62,
                          child: Text(
                            hideBalances ? '•••' : '\$${Fmt.compact(top[i].value)}',
                            textAlign: TextAlign.right,
                            style: OrbitText.style(10, color: OrbitColors.dim, tabular: true),
                          ),
                        ),
                      ],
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

class _DonutPainter extends CustomPainter {
  _DonutPainter({required this.values, required this.colors});

  final List<double> values;
  final List<Color> colors;

  @override
  void paint(Canvas canvas, Size size) {
    final total = values.fold(0.0, (a, b) => a + b);
    if (total <= 0) return;
    final center = Offset(size.width / 2, size.height / 2);
    final radius = size.width / 2 - 7;
    final rect = Rect.fromCircle(center: center, radius: radius);
    var start = -math.pi / 2;

    for (var i = 0; i < values.length; i++) {
      final sweep = values[i] / total * math.pi * 2;
      if (sweep <= 0.001) continue;
      final color = colors[i % colors.length];
      final gap = values.length == 1 ? 0.0 : 0.045;
      final arcSweep = math.max(0.0, sweep - gap);

      final glow = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 16
        ..color = color.withValues(alpha: 0.18)
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 8);
      canvas.drawArc(rect, start, arcSweep, false, glow);

      final paint = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 11
        ..strokeCap = StrokeCap.round
        ..color = color;
      canvas.drawArc(rect, start, arcSweep, false, paint);

      final highlight = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.2
        ..strokeCap = StrokeCap.round
        ..color = Colors.white.withValues(alpha: 0.35);
      canvas.drawArc(
        Rect.fromCircle(center: center, radius: radius + 3),
        start,
        math.min(arcSweep, 0.4),
        false,
        highlight,
      );

      start += sweep;
    }
  }

  @override
  bool shouldRepaint(covariant _DonutPainter oldDelegate) =>
      oldDelegate.values != values;
}

class _BalancesSection extends StatelessWidget {
  const _BalancesSection({
    required this.account,
    required this.hideSmall,
    required this.hideBalances,
  });

  final AccountStore account;
  final bool hideSmall;
  final bool hideBalances;

  @override
  Widget build(BuildContext context) {
    final all = (account.snapshot?.details ?? const <BalanceEntry>[])
        .where((e) => e.eq > 0 || e.eqUsd > 0)
        .toList();
    final details = all.where((e) => e.value > (hideSmall ? 1 : 0)).toList();
    final shown = details.take(7).toList();

    return GlassPanel(
      padding: const EdgeInsets.fromLTRB(14, 8, 14, 6),
      radius: 22,
      child: Column(
        children: [
          for (var i = 0; i < shown.length; i++) ...[
            _BalanceRow(
              entry: shown[i],
              account: account,
              hideBalances: hideBalances,
              onTap: () => _showAllBalances(context, all, account, hideBalances),
            ),
            if (i != shown.length - 1)
              Divider(height: 1, color: OrbitColors.line),
          ],
          if (details.length > shown.length || shown.isEmpty)
            GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: () => _showAllBalances(context, all, account, hideBalances),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 11),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(
                      shown.isEmpty
                          ? '查看全部资产'
                          : '查看全部 ${details.length} 种资产',
                      style: OrbitText.style(10.5, color: OrbitColors.aquaInk),
                    ),
                    const SizedBox(width: 3),
                    Icon(Icons.expand_more_rounded, size: 14, color: OrbitColors.aquaInk),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  void _showAllBalances(
    BuildContext context,
    List<BalanceEntry> entries,
    AccountStore account,
    bool hideBalances,
  ) {
    showOrbitSheet(
      context,
      builder: (ctx) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Text('全部资产', style: OrbitText.style(19, weight: FontWeight.w700)),
                const Spacer(),
                Text(
                  '${entries.length} 种',
                  style: OrbitText.style(11, color: OrbitColors.mute),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Flexible(
              child: ListView.separated(
                shrinkWrap: true,
                itemCount: entries.length,
                separatorBuilder: (_, _) => Divider(
                  height: 1,
                  color: OrbitColors.line,
                ),
                itemBuilder: (context, i) {
                  final e = entries[i];
                  return _BalanceRow(
                    entry: e,
                    account: account,
                    hideBalances: hideBalances,
                    dense: true,
                    onTap: null,
                  );
                },
              ),
            ),
          ],
        );
      },
    );
  }
}

class _BalanceRow extends StatelessWidget {
  const _BalanceRow({
    required this.entry,
    required this.account,
    required this.hideBalances,
    this.onTap,
    this.dense = false,
  });

  final BalanceEntry entry;
  final AccountStore account;
  final bool hideBalances;
  final VoidCallback? onTap;
  final bool dense;

  @override
  Widget build(BuildContext context) {
    final pct = account.changePctOf(entry.ccy);
    final stable = entry.ccy.toUpperCase() == 'USDT' ||
        entry.ccy.toUpperCase() == 'USDC' ||
        entry.ccy.toUpperCase() == 'USD';
    final row = Padding(
      padding: EdgeInsets.symmetric(vertical: dense ? 9 : 10),
      child: Row(
        children: [
          CoinAvatar(symbol: entry.ccy, size: dense ? 30 : 34),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Text(
                      entry.ccy,
                      style: OrbitText.style(
                        dense ? 12 : 13,
                        weight: FontWeight.w700,
                      ),
                    ),
                    if (entry.frozen > 0) ...[
                      const SizedBox(width: 5),
                      GlowBadge(
                        label: '冻结 ${Fmt.amount(entry.frozen, maxDecimals: 4)}',
                        color: OrbitColors.amberInk,
                        fontSize: 8,
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 2),
                Text(
                  '可用 ${Fmt.amount(entry.avail, maxDecimals: 6)}',
                  style: OrbitText.style(9.5, color: OrbitColors.mute),
                ),
              ],
            ),
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                hideBalances
                    ? '••••'
                    : '\$${Fmt.price(entry.value, decimals: entry.value >= 1000 ? 2 : 2)}',
                style: OrbitText.style(
                  dense ? 12 : 13,
                  weight: FontWeight.w600,
                  tabular: true,
                ),
              ),
              const SizedBox(height: 3),
              if (stable)
                Text(
                  '≈ 1.00',
                  style: OrbitText.style(9, color: OrbitColors.mute),
                )
              else
                Text(
                  Fmt.pct(pct),
                  style: OrbitText.style(
                    9.5,
                    weight: FontWeight.w600,
                    color: OrbitColors.change(pct),
                    tabular: true,
                  ),
                ),
            ],
          ),
        ],
      ),
    );
    if (onTap == null) return row;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: onTap,
      child: row,
    );
  }
}

class _PositionsCard extends StatelessWidget {
  const _PositionsCard({required this.account, required this.onTap});

  final AccountStore account;
  final ValueChanged<Position> onTap;

  @override
  Widget build(BuildContext context) {
    return GlassPanel(
      padding: const EdgeInsets.fromLTRB(14, 6, 14, 6),
      radius: 22,
      child: Column(
        children: [
          for (var i = 0; i < account.positions.length; i++) ...[
            Pressable(
              onTap: () => onTap(account.positions[i]),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: _PositionRow(position: account.positions[i]),
              ),
            ),
            if (i != account.positions.length - 1)
              Divider(height: 1, color: OrbitColors.line),
          ],
        ],
      ),
    );
  }
}

class _PositionRow extends StatelessWidget {
  const _PositionRow({required this.position});

  final Position position;

  @override
  Widget build(BuildContext context) {
    final long = position.posSide == 'long' || position.pos > 0;
    final pnl = position.upl;
    final pair = position.instId.replaceAll('-SWAP', '').replaceFirst('-', '/');
    final base = position.instId.split('-').first;

    return Column(
      children: [
        Row(
          children: [
            CoinAvatar(symbol: base, size: 30),
            const SizedBox(width: 9),
            Text(pair, style: OrbitText.style(12.5, weight: FontWeight.w700)),
            const SizedBox(width: 6),
            GlowBadge(
              label: long ? '多' : '空',
              color: long ? OrbitColors.greenInk : OrbitColors.redInk,
              fontSize: 8.5,
            ),
            const SizedBox(width: 5),
            GlowBadge(
              label: '${Fmt.amount(position.lever, maxDecimals: 0)}x',
              color: OrbitColors.violetInk,
              fontSize: 8.5,
            ),
            const Spacer(),
            Text(
              Fmt.signed(pnl),
              style: OrbitText.style(
                13,
                weight: FontWeight.w700,
                color: OrbitColors.change(pnl),
                tabular: true,
              ),
            ),
          ],
        ),
        const SizedBox(height: 7),
        Row(
          children: [
            _SubStat(
              label: '持仓量',
              value: Fmt.amount(position.absPos, maxDecimals: 2),
            ),
            _SubStat(
              label: '开仓均价',
              value: Fmt.price(position.avgPx, decimals: 2),
            ),
            _SubStat(
              label: '收益率',
              value: Fmt.pct(position.uplRatio * 100),
              color: OrbitColors.change(pnl),
            ),
            _SubStat(
              label: '保证金',
              value: Fmt.price(position.margin, decimals: 2),
              alignEnd: true,
            ),
          ],
        ),
      ],
    );
  }
}

class _SubStat extends StatelessWidget {
  const _SubStat({
    required this.label,
    required this.value,
    this.color,
    this.alignEnd = false,
  });

  final String label;
  final String value;
  final Color? color;
  final bool alignEnd;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Column(
        crossAxisAlignment:
            alignEnd ? CrossAxisAlignment.end : CrossAxisAlignment.start,
        children: [
          Text(label, style: OrbitText.style(8.5, color: OrbitColors.mute)),
          const SizedBox(height: 2),
          Text(
            value,
            style: OrbitText.style(
              10,
              weight: FontWeight.w600,
              color: color ?? OrbitColors.dim,
              tabular: true,
            ),
          ),
        ],
      ),
    );
  }
}

class _OrdersCard extends StatelessWidget {
  const _OrdersCard({required this.account});

  final AccountStore account;

  Future<void> _cancel(BuildContext context, OrderRec order) async {
    try {
      await account.cancelOrder(order);
      if (context.mounted) {
        OrbitToast.show(context, '已提交撤单 · ${order.instId}');
      }
    } catch (e) {
      if (context.mounted) {
        OrbitToast.show(context, '撤单失败：$e', error: true);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final orders = account.orders.take(4).toList();
    return GlassPanel(
      padding: const EdgeInsets.fromLTRB(14, 4, 10, 4),
      radius: 22,
      child: Column(
        children: [
          for (var i = 0; i < orders.length; i++) ...[
            Row(
              children: [
                GlowBadge(
                  label: orders[i].side == 'buy' ? '买' : '卖',
                  color: orders[i].side == 'buy'
                      ? OrbitColors.greenInk
                      : OrbitColors.redInk,
                  fontSize: 8.5,
                ),
                const SizedBox(width: 8),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      orders[i].instId.replaceFirst('-SWAP', ' 永续'),
                      style: OrbitText.style(11.5, weight: FontWeight.w600),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      orders[i].ordType == 'market'
                          ? '市价 · ${Fmt.amount(orders[i].sz, maxDecimals: 4)}'
                          : '@ ${Fmt.price(orders[i].px, decimals: 4)} · ${Fmt.amount(orders[i].sz, maxDecimals: 4)}',
                      style: OrbitText.style(9.5, color: OrbitColors.mute, tabular: true),
                    ),
                  ],
                ),
                const Spacer(),
                Text(
                  orders[i].stateLabel,
                  style: OrbitText.style(9, color: OrbitColors.dim),
                ),
                GlassIconButton(
                  icon: Icons.close_rounded,
                  size: 28,
                  color: OrbitColors.dim,
                  onTap: () => _cancel(context, orders[i]),
                ),
              ],
            ),
            if (i != orders.length - 1)
              Divider(height: 18, color: OrbitColors.line),
          ],
        ],
      ),
    );
  }
}

class _FillsCard extends StatelessWidget {
  const _FillsCard({required this.account});

  final AccountStore account;

  @override
  Widget build(BuildContext context) {
    final fills = account.fills.take(5).toList();
    return GlassPanel(
      padding: const EdgeInsets.fromLTRB(14, 6, 14, 6),
      radius: 22,
      child: Column(
        children: [
          for (var i = 0; i < fills.length; i++) ...[
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Row(
                children: [
                  StatusDot(
                    color: fills[i].side == 'buy' ? OrbitColors.greenInk : OrbitColors.redInk,
                    size: 5,
                  ),
                  const SizedBox(width: 8),
                  Text(
                    fills[i].instId.replaceFirst('-SWAP', ''),
                    style: OrbitText.style(11, weight: FontWeight.w600),
                  ),
                  const SizedBox(width: 6),
                  Text(
                    '${fills[i].side == 'buy' ? '买入' : '卖出'} ${Fmt.amount(fills[i].fillSz, maxDecimals: 4)}',
                    style: OrbitText.style(9, color: OrbitColors.mute),
                  ),
                  const Spacer(),
                  Text(
                    '@ ${Fmt.price(fills[i].fillPx, decimals: 4)}',
                    style: OrbitText.style(10, color: OrbitColors.dim, tabular: true),
                  ),
                  const SizedBox(width: 8),
                  SizedBox(
                    width: 58,
                    child: Text(
                      Fmt.timeAgo(fills[i].ts),
                      textAlign: TextAlign.right,
                      style: OrbitText.style(8.5, color: OrbitColors.mute),
                    ),
                  ),
                ],
              ),
            ),
            if (i != fills.length - 1)
              Divider(height: 1, color: OrbitColors.line),
          ],
        ],
      ),
    );
  }
}
