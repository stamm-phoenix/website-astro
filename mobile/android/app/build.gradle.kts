plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
  id("com.margelo.nitroui")
}

android {
  namespace = "de.stammphoenix.leitende.demo"
  compileSdk = 36
  ndkVersion = "29.0.14206865"
  defaultConfig {
    applicationId = "de.stammphoenix.leitende.demo"
    minSdk = 26
    targetSdk = 36
    versionCode = 1
    versionName = "1.0"
  }
  buildTypes {
    getByName("release") {
      // The demo APK runs without the dev server. Use the local, disposable debug key.
      signingConfig = signingConfigs.getByName("debug")
      isMinifyEnabled = true
      isShrinkResources = true
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
    }
  }
}

dependencies {
  val runtime = project(":runtime")
  implementation(runtime)
  implementation("androidx.activity:activity:1.10.1")
  implementation("com.google.android.material:material:1.14.0")
}
