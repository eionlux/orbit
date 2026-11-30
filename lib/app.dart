import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'app_state.dart';
import 'core/theme.dart';
import 'features/shell.dart';
import 'ui/glass/liquid_glass.dart';

class OrbitApp extends StatefulWidget {
  const OrbitApp({super.key, required this.state});

  final OrbitState state;

  @override
  State<OrbitApp> createState() => _OrbitAppState();
}

class _OrbitAppState extends State<OrbitApp> {
  OrbitSkin _skin = OrbitSkin.paper;

  @override
  void initState() {
    super.initState();
    _skin = widget.state.settings.skin;
    OrbitColors.skin = _skin;
    _applySystemBars();
    widget.state.settings.addListener(_onSettings);
  }

  @override
  void dispose() {
    widget.state.settings.removeListener(_onSettings);
    super.dispose();
  }

  void _onSettings() {
    final next = widget.state.settings.skin;
    if (next == _skin) return;
    setState(() {
      _skin = next;
      OrbitColors.skin = next;
    });
    _applySystemBars();
  }

  void _applySystemBars() {
    final night = _skin == OrbitSkin.carbon;
    SystemChrome.setSystemUIOverlayStyle(
      SystemUiOverlayStyle(
        statusBarColor: Colors.transparent,
        statusBarIconBrightness: night ? Brightness.light : Brightness.dark,
        statusBarBrightness: night ? Brightness.dark : Brightness.light,
        systemNavigationBarColor: OrbitColors.canvas,
        systemNavigationBarIconBrightness:
            night ? Brightness.light : Brightness.dark,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    // `standard` drops haze and dispersion from the shader; `ultra` keeps the
    // whole optic. That cost was measured with forty glass panes on screen.
    // Cards are paper now, so the dock is the only pane left on the capture
    // atlas and the full stack is affordable again.
    //
    // OrbitScope must sit above the Navigator; otherwise routes pushed with
    // MaterialPageRoute (设置页、K 线详情等) build outside the scope and crash.
    //
    // The MaterialApp key follows the skin: a switch rebuilds the whole tree
    // from the root, which is the only reliable way to repaint colours that
    // live in a static palette.
    return OrbitScope(
      state: widget.state,
      child: MaterialApp(
        key: ValueKey(_skin),
        title: 'Orbit',
        debugShowCheckedModeBanner: false,
        theme: buildOrbitTheme(),
        scrollBehavior: const OrbitScrollBehavior(),
        builder: (context, child) {
          return LiquidGlassScope(
            enabled: true,
            quality: LiquidGlassQuality.ultra,
            child: LiquidGlassHost(
              enabled: true,
              child: child ?? const SizedBox.shrink(),
            ),
          );
        },
        home: const OrbitShell(),
      ),
    );
  }
}

class OrbitScrollBehavior extends MaterialScrollBehavior {
  const OrbitScrollBehavior();

  @override
  ScrollPhysics getScrollPhysics(BuildContext context) {
    return const BouncingScrollPhysics(parent: AlwaysScrollableScrollPhysics());
  }

  @override
  Set<PointerDeviceKind> get dragDevices => {
        PointerDeviceKind.touch,
        PointerDeviceKind.mouse,
        PointerDeviceKind.stylus,
        PointerDeviceKind.trackpad,
      };
}
