import 'package:flutter/material.dart';

import '../../app_state.dart';
import '../../core/format.dart';
import '../../core/glass.dart';
import '../../core/theme.dart';
import '../../data/models.dart';
import '../settings/settings_page.dart';
import '../shell.dart';

/// Dedicated positions tab: every open position of the bound OKX account.
class PositionsPage extends StatelessWidget {
  const PositionsPage({super.key});

  @override
  Widget build(BuildContext context) {
    final state = OrbitScope.of(context);
    return AnimatedBuilder(
      animation: Listenable.merge([state.account, state.settings, state.market]),
      builder: (context, _) {
        final account = state.account;
        final settings = state.settings;
        final positions = [...account.positions]
          ..sort((a, b) => b.upl.abs().compareTo(a.upl.abs()));

        // Spot margin has no entry in OKX's positions endpoint: the trade
        // shows up as coin balance plus a currency debt. Surface those debts
        // so leveraged spot trades are visible here too.
        final debts = <_DebtRow>[];
        if (settings.hasCredentials) {
          for (final e in account.snapshot?.details ?? const <BalanceEntry>[]) {
            if (e.liab.abs() < 1e-12) continue;
            final ccy = e.ccy.toUpperCase();
            final px = ccy == 'USDT' || ccy == 'USDC'
                ? 1.0
                : (state.market.tickerFor('$ccy-USDT')?.last ?? 0);
            debts.add(_DebtRow(ccy: ccy, amount: e.liab, usd: e.liab * px));
          }
        }

        return ListView(
          padding: const EdgeInsets.fromLTRB(8, 8, 8, orbitNavSpace),
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('持仓', style: OrbitText.title),
                      const SizedBox(height: 4),
                      Text(
                        settings.hasCredentials
                            ? '${account.posModeLabel} · ${account.updatedLabel}'
                            : '当前 API 账户的全部仓位',
                        style: OrbitText.style(10.5, color: OrbitColors.muteOnDark),
                      ),
                    ],
                  ),
                ),
                GlassIconButton(
                  icon: Icons.refresh_rounded,
                  size: 38,
                  onTap: () => account.refresh(),
                ),
                const SizedBox(width: 8),
                GlassIconButton(
                  icon: Icons.tune_rounded,
                  size: 38,
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => const SettingsPage()),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 18),
            if (!settings.hasCredentials)
              const _BindPrompt()
            else ...[
              _SummaryPanel(positions: positions),
              const SizedBox(height: 18),
              if (account.loading && positions.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 60),
                  child: Center(child: OrbitLoader(size: 34)),
                )
              else if (positions.isEmpty)
                _EmptyPanel(
                  error: account.error,
                  onRetry: account.refresh,
                  hasDebt: debts.isNotEmpty,
                )
              else
                for (final p in positions) ...[
                  _PositionCard(
                    position: p,
                    markPrice: state.market.tickerFor(p.instId)?.last ?? 0,
                    hideBalances: settings.hideBalances,
                    onClose: () => state.openTrade(
                      instId: p.instId,
                      type: p.instType == 'SWAP' ? InstType.swap : InstType.spot,
                      side: _closeSide(p),
                      margin: p.instType == 'MARGIN',
                    ),
                  ),
                  const SizedBox(height: 12),
                ],
              if (debts.isNotEmpty) ...[
                const SizedBox(height: 6),
                _DebtPanel(debts: debts, hideBalances: settings.hideBalances),
              ],
              if (account.error != null && positions.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(
                  account.error!,
                  style: OrbitText.style(10, color: OrbitColors.redInk, height: 1.5),
                ),
              ],
            ],
          ],
        );
      },
    );
  }

  static String _closeSide(Position p) {
    if (p.posSide == 'long') return 'sell';
    if (p.posSide == 'short') return 'buy';
    return p.pos > 0 ? 'sell' : 'buy';
  }
}

class _BindPrompt extends StatelessWidget {
  const _BindPrompt();

  @override
  Widget build(BuildContext context) {
    return GlassPanel(
      padding: const EdgeInsets.all(22),
      radius: 24,
      glowColor: OrbitColors.aquaInk,
      child: Column(
        children: [
          Icon(
            Icons.account_balance_wallet_outlined,
            size: 38,
            color: OrbitColors.aquaInk,
          ),
          const SizedBox(height: 14),
          Text(
            '绑定 API 密钥后查看持仓',
            style: OrbitText.style(14, weight: FontWeight.w700),
          ),
          const SizedBox(height: 8),
          Text(
            '持仓数据来自当前绑定的 OKX 账户，密钥 AES-256 加密保存在本机。',
            textAlign: TextAlign.center,
            style: OrbitText.style(10.5, color: OrbitColors.dim, height: 1.6),
          ),
          const SizedBox(height: 18),
          GlassButton(
            label: '绑定 API 密钥',
            icon: Icons.vpn_key_rounded,
            height: 44,
            fontSize: 12.5,
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => const SettingsPage()),
            ),
          ),
        ],
      ),
    );
  }
}

class _SummaryPanel extends StatelessWidget {
  const _SummaryPanel({required this.positions});

  final List<Position> positions;

  @override
  Widget build(BuildContext context) {
    final upl = positions.fold<double>(0, (s, p) => s + p.upl);
    final margin = positions.fold<double>(0, (s, p) => s + p.margin);
    final color = upl >= 0 ? OrbitColors.greenInk : OrbitColors.redInk;
    return GlassPanel(
      padding: const EdgeInsets.fromLTRB(18, 16, 18, 16),
      radius: 24,
      glowColor: upl >= 0 ? OrbitColors.greenInk : OrbitColors.redInk,
      child: Row(
        children: [
          Expanded(
            flex: 3,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '未实现盈亏 (USDT)',
                  style: OrbitText.style(10, color: OrbitColors.mute),
                ),
                const SizedBox(height: 6),
                Text(
                  Fmt.signed(upl, symbol: ''),
                  style: OrbitText.style(24, weight: FontWeight.w800, color: color),
                ),
              ],
            ),
          ),
          Expanded(
            flex: 2,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Text(
                  '${positions.length} 个仓位',
                  style: OrbitText.style(11, weight: FontWeight.w600),
                ),
                const SizedBox(height: 6),
                Text(
                  '保证金 ${Fmt.compact(margin)}',
                  style: OrbitText.style(10, color: OrbitColors.dim),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _EmptyPanel extends StatelessWidget {
  const _EmptyPanel({this.error, required this.onRetry, this.hasDebt = false});

  final String? error;
  final Future<void> Function() onRetry;
  final bool hasDebt;

  @override
  Widget build(BuildContext context) {
    return GlassPanel(
      padding: const EdgeInsets.all(26),
      radius: 24,
      child: Column(
        children: [
          Icon(
            error != null ? Icons.cloud_off_rounded : Icons.inbox_rounded,
            size: 34,
            color: error != null ? OrbitColors.redInk : OrbitColors.mute,
          ),
          const SizedBox(height: 12),
          Text(
            error != null
                ? '持仓同步失败'
                : hasDebt
                    ? '暂无合约仓位'
                    : '当前没有持仓',
            style: OrbitText.style(13, weight: FontWeight.w700),
          ),
          const SizedBox(height: 8),
          Text(
            error ??
                (hasDebt
                    ? '你的现货杠杆交易在下方以借币负债展示。'
                    : '合约 / 杠杆仓位开仓后会实时显示在这里。'),
            textAlign: TextAlign.center,
            style: OrbitText.style(10.5, color: OrbitColors.dim, height: 1.6),
          ),
          if (error != null) ...[
            const SizedBox(height: 14),
            GlassButton(
              label: '重试',
              icon: Icons.refresh_rounded,
              height: 40,
              fontSize: 12,
              onTap: onRetry,
            ),
          ],
        ],
      ),
    );
  }
}

class _DebtRow {
  const _DebtRow({required this.ccy, required this.amount, required this.usd});

  final String ccy;
  final double amount;
  final double usd;
}

/// Spot-margin borrowing shown as debt rows (OKX has no position record for it).
class _DebtPanel extends StatelessWidget {
  const _DebtPanel({required this.debts, required this.hideBalances});

  final List<_DebtRow> debts;
  final bool hideBalances;

  @override
  Widget build(BuildContext context) {
    final total = debts.fold<double>(0, (s, d) => s + d.usd);
    return GlassPanel(
      padding: const EdgeInsets.fromLTRB(16, 15, 16, 15),
      radius: 22,
      glowColor: OrbitColors.amberInk,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text(
                '现货杠杆 · 借币',
                style: OrbitText.style(12.5, weight: FontWeight.w700),
              ),
              const SizedBox(width: 7),
              GlowBadge(label: 'MARGIN', color: OrbitColors.amberInk),
              const Spacer(),
              Text(
                hideBalances ? '••••' : '≈ ${Fmt.price(total, decimals: 2)} USDT',
                style: OrbitText.style(11, color: OrbitColors.amberInk, tabular: true),
              ),
            ],
          ),
          const SizedBox(height: 10),
          for (final d in debts)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      d.ccy,
                      style: OrbitText.style(11.5, weight: FontWeight.w600),
                    ),
                  ),
                  Text(
                    hideBalances ? '••••' : Fmt.amount(d.amount, maxDecimals: 6),
                    style: OrbitText.style(11.5, color: OrbitColors.amberInk, tabular: true),
                  ),
                  const SizedBox(width: 14),
                  SizedBox(
                    width: 78,
                    child: Text(
                      hideBalances ? '••••' : '\$${Fmt.price(d.usd, decimals: 2)}',
                      textAlign: TextAlign.right,
                      style: OrbitText.style(10.5, color: OrbitColors.dim, tabular: true),
                    ),
                  ),
                ],
              ),
            ),
          const SizedBox(height: 4),
          Text(
            '买入的币已计入资产；这里是按币种计的借币负债，还款请到 OKX 操作。',
            style: OrbitText.style(9.5, color: OrbitColors.mute, height: 1.5),
          ),
        ],
      ),
    );
  }
}

class _PositionCard extends StatelessWidget {
  const _PositionCard({
    required this.position,
    required this.markPrice,
    required this.hideBalances,
    required this.onClose,
  });

  final Position position;
  final double markPrice;
  final bool hideBalances;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final p = position;
    final long = p.posSide == 'long' || (p.posSide == 'net' && p.pos > 0);
    final sideColor = long ? OrbitColors.greenInk : OrbitColors.redInk;
    final sideLabel = switch (p.posSide) {
      'long' => '多',
      'short' => '空',
      _ => p.pos > 0 ? '净多' : '净空',
    };
    final typeLabel = switch (p.instType) {
      'SWAP' => '永续',
      'FUTURES' => '交割',
      'OPTION' => '期权',
      'MARGIN' => '杠杆',
      _ => p.instType,
    };
    final uplColor = p.upl >= 0 ? OrbitColors.greenInk : OrbitColors.redInk;
    final unit = p.instType == 'SWAP' || p.instType == 'FUTURES' ? '张' : '';

    return GlassPanel(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
      radius: 22,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Row(
                  children: [
                    Flexible(
                      child: Text(
                        p.instId,
                        overflow: TextOverflow.ellipsis,
                        style: OrbitText.style(14, weight: FontWeight.w800),
                      ),
                    ),
                    const SizedBox(width: 7),
                    GlowBadge(label: typeLabel, color: OrbitColors.violetInk),
                    const SizedBox(width: 5),
                    GlowBadge(label: sideLabel, color: sideColor),
                    if (p.lever > 0) ...[
                      const SizedBox(width: 5),
                      GlowBadge(
                        label: '${Fmt.amount(p.lever, maxDecimals: 0)}×',
                        color: OrbitColors.amberInk,
                      ),
                    ],
                  ],
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    hideBalances ? '••••' : Fmt.signed(p.upl, symbol: ''),
                    style: OrbitText.style(
                      15,
                      weight: FontWeight.w800,
                      color: uplColor,
                    ),
                  ),
                  Text(
                    Fmt.pct(p.uplRatio * 100),
                    style: OrbitText.style(10, color: uplColor),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              _cell('数量', '${Fmt.amount(p.absPos)}$unit'),
              _cell('开仓均价', Fmt.price(p.avgPx)),
              _cell('标记价', markPrice > 0 ? Fmt.price(markPrice) : '--'),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              _cell(
                '强平价',
                p.liqPx > 0 ? Fmt.price(p.liqPx) : '--',
                color: p.liqPx > 0 ? OrbitColors.amberInk : null,
              ),
              _cell(
                '保证金',
                hideBalances ? '••••' : Fmt.price(p.margin, decimals: 2),
              ),
              _cell('模式', p.mgnMode == 'cross' ? '全仓' : '逐仓'),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Text(
                '未实现盈亏以 OKX 标记价格计算',
                style: OrbitText.style(9, color: OrbitColors.mute),
              ),
              const Spacer(),
              GestureDetector(
                onTap: onClose,
                child: Container(
                  padding: const EdgeInsets.fromLTRB(12, 6, 12, 6),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.zero,
                    color: sideColor.withValues(alpha: 0.1),
                    border: Border.all(color: sideColor.withValues(alpha: 0.32)),
                  ),
                  child: Text(
                    long ? '卖出 / 平多' : '买入 / 平空',
                    style: OrbitText.style(
                      10.5,
                      weight: FontWeight.w700,
                      color: sideColor,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _cell(String label, String value, {Color? color}) {
    return Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: OrbitText.style(9.5, color: OrbitColors.mute)),
          const SizedBox(height: 3),
          Text(
            value,
            style: OrbitText.style(
              11.5,
              weight: FontWeight.w600,
              color: color ?? OrbitColors.ink,
            ),
          ),
        ],
      ),
    );
  }
}
