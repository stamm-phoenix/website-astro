package com.margelo.nitro.app.phoenixappearance

import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Outline
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.InsetDrawable
import android.graphics.drawable.LayerDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Build
import android.view.View
import android.view.ViewOutlineProvider
import android.widget.LinearLayout
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.android.material.bottomnavigation.BottomNavigationView
import kotlin.math.max
import kotlin.math.roundToInt

private const val BAR_HEIGHT = 64
private const val BAR_RADIUS = 28
private const val ITEM_INSET = 4
private const val EDGE = 12
private const val GAP = 6
private const val MAX_WIDTH = 480

/**
 * One UI 9: eine schwebende, runde Leiste, in der die Auswahl das ganze Ziel samt Beschriftung füllt.
 * Ziele, Abzeichen, Auswahl und TalkBack bleiben bei Materials Leiste.
 */
internal fun floatTabBar(bar: BottomNavigationView, page: Int) {
  (bar.parent as? View)?.setBackgroundColor(page)

  bar.outlineProvider =
    object : ViewOutlineProvider() {
      override fun getOutline(view: View, outline: Outline) {
        outline.setRoundRect(0, 0, view.width, view.height, view.dp(BAR_RADIUS).toFloat())
      }
    }
  bar.clipToOutline = true
  bar.elevation = bar.dp(6).toFloat()
  // Die Material-Leiste in navigation.xml schaltet ihren Schatten ab, die schwebende braucht ihn.
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
    bar.outlineAmbientShadowColor = Color.BLACK
    bar.outlineSpotShadowColor = Color.BLACK
  }

  // Die Menüansicht übernimmt sonst Materials Mindesthöhe von 80 dp und ragt aus der Leiste.
  bar.getChildAt(0).minimumHeight = bar.dp(BAR_HEIGHT)
  bar.itemPaddingTop = bar.dp(10)
  bar.itemPaddingBottom = bar.dp(10)
  bar.setItemTextAppearanceActiveBoldEnabled(false)
  bar.isItemActiveIndicatorEnabled = false
  bar.itemBackground = selection(bar)

  ViewCompat.setOnApplyWindowInsetsListener(bar) { _, insets ->
    place(bar, systemInsets(insets))
    insets
  }
  place(bar, ViewCompat.getRootWindowInsets(bar)?.let(::systemInsets) ?: Insets.NONE)
  ViewCompat.requestApplyInsets(bar)
}

// Ohne die Tastatur: Die Leiste bleibt wie die Material-Leiste unten und damit hinter ihr.
private fun systemInsets(insets: WindowInsetsCompat): Insets =
  insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())

private fun place(bar: BottomNavigationView, insets: Insets) {
  val windowWidth = bar.dp(bar.resources.configuration.screenWidthDp)
  val edge = max(bar.dp(EDGE), (windowWidth - bar.dp(MAX_WIDTH)) / 2)
  val layout = bar.layoutParams as LinearLayout.LayoutParams
  layout.height = bar.dp(BAR_HEIGHT)
  layout.setMargins(max(insets.left, edge), bar.dp(GAP), max(insets.right, edge), insets.bottom + bar.dp(GAP))
  bar.layoutParams = layout
  bar.setPadding(0, 0, 0, 0)
}

private fun selection(bar: BottomNavigationView): RippleDrawable {
  val checked = intArrayOf(android.R.attr.state_checked)
  val selected = bar.itemActiveIndicatorColor?.defaultColor ?: Color.TRANSPARENT
  val fill = ColorStateList(arrayOf(checked, intArrayOf()), intArrayOf(selected, Color.TRANSPARENT))
  val ripple = bar.itemRippleColor ?: ColorStateList.valueOf(Color.TRANSPARENT)
  val drawable = RippleDrawable(ripple, shape(bar, fill), shape(bar, ColorStateList.valueOf(Color.WHITE)))
  drawable.paddingMode = LayerDrawable.PADDING_MODE_STACK
  // Lange Beschriftungen enden in der Auswahl. In der Höhe gelten die Abstände der Leiste.
  drawable.setPadding(bar.dp(ITEM_INSET), 0, bar.dp(ITEM_INSET), 0)
  return drawable
}

private fun shape(bar: View, color: ColorStateList): InsetDrawable {
  val shape = GradientDrawable()
  shape.color = color
  shape.cornerRadius = bar.dp(BAR_RADIUS - ITEM_INSET).toFloat()
  return InsetDrawable(shape, bar.dp(ITEM_INSET))
}

private fun View.dp(value: Int): Int = (value * resources.displayMetrics.density).roundToInt()
