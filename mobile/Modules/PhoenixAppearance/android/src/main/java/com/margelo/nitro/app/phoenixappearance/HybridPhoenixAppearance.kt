package com.margelo.nitro.app.phoenixappearance

import android.content.Context
import android.os.Build
import com.google.android.material.bottomnavigation.BottomNavigationView
import com.margelo.nitro.navigation.NavigationTabsStyle
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.ViewState

class HybridPhoenixAppearance : HybridPhoenixAppearanceSpec() {
  private val preferences = AndroidHost.context.applicationContext
    .getSharedPreferences("appearance", Context.MODE_PRIVATE)

  override var floatingTabBarPage: Double? = null
    set(value) {
      if (field == value) return
      field = value
      val page = value?.let { ViewState.colorToArgb(it) }
      NavigationTabsStyle.restyle = page?.let { color -> { bar: BottomNavigationView -> floatTabBar(bar, color) } }
    }

  override fun manufacturer(): String = Build.MANUFACTURER

  override fun preference(): String = preferences.getString("style", null) ?: "auto"

  override fun setPreference(value: String) {
    val editor = preferences.edit()
    if (value == "auto") editor.remove("style") else editor.putString("style", value)
    editor.apply()
  }

  companion object : HybridPhoenixAppearanceSpec.Companion {
    override fun constructor() = HybridPhoenixAppearance()
  }
}
