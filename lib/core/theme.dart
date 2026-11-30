import 'package:flutter/material.dart';

/// Which skin the app is wearing. `paper` is the white sheet look; `carbon`
/// is the same layout on a black ground.
enum OrbitSkin { paper, carbon }

/// Orbit palette — two skins over one geometry.
///
/// The colours are getters rather than constants so a skin switch repaints the
/// whole app from a single static flag; [OrbitSkin] is stored in settings and
/// applied before the tree builds.
class OrbitColors {
  const OrbitColors._();

  static OrbitSkin skin = OrbitSkin.paper;

  static bool get isNight => skin == OrbitSkin.carbon;

  static Color get canvas =>
      isNight ? const Color(0xFF07080C) : const Color(0xFFF4F5F8);
  static Color get bg => canvas;
  static Color get bgTop =>
      isNight ? const Color(0xFF0B0D12) : const Color(0xFFF7F8FA);
  static Color get surface => paper;

  /// The card sheet.
  static Color get paper =>
      isNight ? const Color(0xFF14161E) : const Color(0xFFFFFFFF);
  static Color get paperSoft =>
      isNight ? const Color(0xFF1C2028) : const Color(0xFFF2F4F7);
  static Color get paperLine =>
      isNight ? const Color(0x1FFFFFFF) : const Color(0x14000000);

  /// The ink that reads on the sheet.
  static Color get ink =>
      isNight ? const Color(0xFFF3F6FF) : const Color(0xFF0B0F1A);
  static Color get inkDim =>
      isNight ? const Color(0xFFA7B2C6) : const Color(0xFF4A5468);
  static Color get inkMute =>
      isNight ? const Color(0xFF6E7889) : const Color(0xFF8790A2);

  static Color get text => ink;
  static Color get dim => inkDim;
  static Color get mute => inkMute;

  // Historical aliases kept so call sites that predate the skin switch still
  // resolve; both map onto the sheet's secondary inks.
  static Color get dimOnDark => inkDim;
  static Color get muteOnDark => inkMute;

  static const aqua = Color(0xFF6FF2FF);
  static const violet = Color(0xFF8B7CFF);
  static const pink = Color(0xFFFF7AC8);
  static const green = Color(0xFF37E5A7);
  static const red = Color(0xFFFF5F7E);
  static const amber = Color(0xFFFFC46B);
  static const blue = Color(0xFF5FB6FF);

  static Color get line =>
      isNight ? const Color(0x1FFFFFFF) : const Color(0x14000000);
  static Color get lineSoft =>
      isNight ? const Color(0x12FFFFFF) : const Color(0x0D000000);

  // Accents tuned to sit on the sheet: dark on paper, neon in the dark.
  static Color get aquaInk => isNight ? aqua : const Color(0xFF0A7E90);
  static Color get violetInk => isNight ? violet : const Color(0xFF5A3FD6);
  static Color get pinkInk => isNight ? pink : const Color(0xFFC42E8E);
  static Color get greenInk => isNight ? green : const Color(0xFF0B8F5E);
  static Color get redInk => isNight ? red : const Color(0xFFD23552);
  static Color get amberInk => isNight ? amber : const Color(0xFFB0730A);
  static Color get blueInk => isNight ? blue : const Color(0xFF1B6FD0);

  static Color get up => greenInk;
  static Color get down => redInk;

  static Color change(double value) => value >= 0 ? greenInk : redInk;

  /// The on-sheet twin of an accent, for numbers and badges.
  static Color onPaper(Color accent) {
    if (accent == aqua) return aquaInk;
    if (accent == violet) return violetInk;
    if (accent == pink) return pinkInk;
    if (accent == green) return greenInk;
    if (accent == red) return redInk;
    if (accent == amber) return amberInk;
    if (accent == blue) return blueInk;
    return accent;
  }
}

class OrbitGrad {
  const OrbitGrad._();

  static LinearGradient get primary => LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [OrbitColors.aqua, OrbitColors.violet],
      );

  /// The paper-skin counterpart of [primary]: deep teal into deep violet so
  /// white labels stay legible on a white sheet.
  static LinearGradient get primaryInk => LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [OrbitColors.aquaInk, OrbitColors.violetInk],
      );

  /// Whichever of the two reads correctly on the current skin.
  static LinearGradient get accent => OrbitColors.isNight ? primary : primaryInk;

  static const violet = LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [Color(0xFF9B8CFF), Color(0xFF6B5BFF)],
  );

  static const buy = LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [Color(0xFF2FE0A3), Color(0xFF16BDD0)],
  );

  static const sell = LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [Color(0xFFFF6F8E), Color(0xFFFF4D6D)],
  );

  /// Paper-skin trade buttons: deep enough for white text.
  static LinearGradient get buyInk => LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [OrbitColors.greenInk, OrbitColors.aquaInk],
      );

  static LinearGradient get sellInk => LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [OrbitColors.redInk, OrbitColors.pinkInk],
      );

  static LinearGradient get buyAccent => OrbitColors.isNight ? buy : buyInk;
  static LinearGradient get sellAccent => OrbitColors.isNight ? sell : sellInk;

  static const glass = LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [
      Color(0x2EFFFFFF),
      Color(0x14FFFFFF),
      Color(0x08FFFFFF),
    ],
    stops: [0.0, 0.45, 1.0],
  );

  static const glassSoft = LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [Color(0x1FFFFFFF), Color(0x0BFFFFFF)],
  );

  static const nav = LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [Color(0x2BFFFFFF), Color(0x0DFFFFFF), Color(0x14FFFFFF)],
  );

  static const divider = LinearGradient(
    colors: [Color(0x00FFFFFF), Color(0x1FFFFFFF), Color(0x00FFFFFF)],
  );

  static const topShine = LinearGradient(
    colors: [
      Color(0x00FFFFFF),
      Color(0x66FFFFFF),
      Color(0x00FFFFFF),
    ],
  );
}

class OrbitText {
  const OrbitText._();

  static const fontFallback = <String>[
    'SF Pro Display',
    'Microsoft YaHei UI',
    'PingFang SC',
    'Noto Sans SC',
    'Segoe UI',
  ];

  static TextStyle style(
    double size, {
    FontWeight weight = FontWeight.w500,
    Color? color,
    double letterSpacing = 0,
    double height = 1.25,
    bool tabular = false,
  }) {
    return TextStyle(
      fontSize: size,
      fontWeight: weight,
      color: color,
      letterSpacing: letterSpacing,
      height: height,
      fontFamilyFallback: fontFallback,
      fontFeatures: tabular ? const [FontFeature.tabularFigures()] : null,
    );
  }

  static TextStyle get display => style(
        38,
        weight: FontWeight.w700,
        letterSpacing: -1.2,
        height: 1.05,
        tabular: true,
      );

  static TextStyle get title =>
      style(25, weight: FontWeight.w700, letterSpacing: -0.4);

  static TextStyle get section =>
      style(15, weight: FontWeight.w600, letterSpacing: 0.1);

  static TextStyle get body => style(14, weight: FontWeight.w500);

  static TextStyle get caption => style(12, color: OrbitColors.dim);

  static TextStyle get micro =>
      style(10.5, color: OrbitColors.mute, letterSpacing: 0.4);

  static TextStyle get number => style(
        14,
        weight: FontWeight.w600,
        tabular: true,
        letterSpacing: -0.1,
      );
}

ThemeData buildOrbitTheme() {
  final night = OrbitColors.isNight;
  final base = ThemeData(
    useMaterial3: true,
    brightness: night ? Brightness.dark : Brightness.light,
    scaffoldBackgroundColor: Colors.transparent,
  );

  return base.copyWith(
    colorScheme: (night ? const ColorScheme.dark() : const ColorScheme.light())
        .copyWith(
      primary: OrbitColors.aquaInk,
      secondary: OrbitColors.violetInk,
      surface: OrbitColors.paper,
      onSurface: OrbitColors.ink,
      error: OrbitColors.redInk,
      onPrimary: Colors.white,
    ),
    splashFactory: NoSplash.splashFactory,
    highlightColor: Colors.transparent,
    hoverColor: OrbitColors.ink.withValues(alpha: 0.04),
    dividerColor: OrbitColors.line,
    textSelectionTheme: TextSelectionThemeData(
      cursorColor: OrbitColors.aquaInk,
      selectionColor: OrbitColors.aquaInk.withValues(alpha: 0.18),
      selectionHandleColor: OrbitColors.aquaInk,
    ),
    textTheme: base.textTheme.apply(
      fontFamilyFallback: OrbitText.fontFallback,
      bodyColor: OrbitColors.ink,
      displayColor: OrbitColors.ink,
    ),
    snackBarTheme: SnackBarThemeData(
      backgroundColor:
          (night ? const Color(0xFF262B36) : const Color(0xFF111827))
              .withValues(alpha: 0.97),
      contentTextStyle: OrbitText.style(13, height: 1.3, color: Colors.white),
      behavior: SnackBarBehavior.floating,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(color: Colors.white.withValues(alpha: 0.12)),
      ),
      insetPadding: const EdgeInsets.fromLTRB(20, 0, 20, 104),
      actionTextColor: OrbitColors.aqua,
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: Colors.transparent,
      surfaceTintColor: Colors.transparent,
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: OrbitColors.paper,
      surfaceTintColor: Colors.transparent,
      titleTextStyle:
          OrbitText.style(18, weight: FontWeight.w700, color: OrbitColors.ink),
      contentTextStyle:
          OrbitText.style(12.5, color: OrbitColors.inkDim, height: 1.5),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.zero),
    ),
    iconTheme: IconThemeData(color: OrbitColors.inkDim),
  );
}
