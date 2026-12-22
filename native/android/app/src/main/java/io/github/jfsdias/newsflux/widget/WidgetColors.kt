package io.github.jfsdias.newsflux.widget

import android.content.Context
import android.content.res.Configuration
import android.os.Build
import androidx.annotation.ColorInt
import androidx.core.content.ContextCompat

/**
 * Widget colours: dynamic system colours on Android 12+, the app's dark
 * palette (#0B0D10 background, #D94A3D accent) as fallback and in dark mode.
 */
data class WidgetColors(
    @ColorInt val background: Int,
    @ColorInt val surface: Int,
    @ColorInt val text: Int,
    @ColorInt val textSecondary: Int,
    @ColorInt val accent: Int,
) {
    companion object {
        private const val DARK_BG = 0xFF0B0D10.toInt()
        private const val DARK_SURFACE = 0xFF171B21.toInt()
        private const val DARK_TEXT = 0xFFF2F4F6.toInt()
        private const val DARK_TEXT_SECONDARY = 0xFF9AA3AD.toInt()
        private const val ACCENT = 0xFFD94A3D.toInt()

        fun of(context: Context): WidgetColors {
            val night = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK ==
                Configuration.UI_MODE_NIGHT_YES
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !night) {
                // Dynamic colours from the system when available (light mode).
                return WidgetColors(
                    background = ContextCompat.getColor(context, android.R.color.system_neutral1_10),
                    surface = ContextCompat.getColor(context, android.R.color.system_neutral1_50),
                    text = ContextCompat.getColor(context, android.R.color.system_neutral1_900),
                    textSecondary = ContextCompat.getColor(context, android.R.color.system_neutral1_700),
                    accent = ContextCompat.getColor(context, android.R.color.system_accent1_600),
                )
            }
            return WidgetColors(DARK_BG, DARK_SURFACE, DARK_TEXT, DARK_TEXT_SECONDARY, ACCENT)
        }
    }
}
