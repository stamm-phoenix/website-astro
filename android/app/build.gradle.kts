plugins {
    alias(libs.plugins.android.application)
}

// The app opens the Leitendenbereich on this host. Another host can be passed with
// -PsiteHost=…; it needs its own /.well-known/assetlinks.json, readable without login.
val siteHost = providers.gradleProperty("siteHost").getOrElse("www.stamm-phoenix.de")

// Every upload to Google Play needs a higher versionCode: -PversionCode=… (CI passes the run number).
val appVersionCode = providers.gradleProperty("versionCode").getOrElse("1").toInt()
val appVersionName = providers.gradleProperty("versionName").getOrElse("1.0.0")

// The upload key stays outside the repository (docs/android-app.md). Without these variables the
// release build is unsigned and can only be checked, not uploaded.
val uploadKeystore = providers.environmentVariable("ANDROID_UPLOAD_KEYSTORE").orNull

android {
    namespace = "de.stammphoenix.leitende"
    compileSdk = 37

    defaultConfig {
        applicationId = "de.stammphoenix.leitende"
        minSdk = 26
        targetSdk = 37
        versionCode = appVersionCode
        versionName = appVersionName

        manifestPlaceholders["siteHost"] = siteHost
        resValue("string", "launchUrl", "https://$siteHost/leitendenbereich-app/")
        // Lets the browser open the site full screen; the site confirms it in assetlinks.json.
        resValue(
            "string",
            "assetStatements",
            // Quotes are escaped for the XML string resource.
            """[{\"relation\": [\"delegate_permission/common.handle_all_urls\"], \"target\": {\"namespace\": \"web\", \"site\": \"https://$siteHost\"}}]""",
        )
    }

    signingConfigs {
        if (uploadKeystore != null) {
            create("upload") {
                // A relative path counts from android/, where ./gradlew runs.
                storeFile = rootProject.file(uploadKeystore)
                storePassword = providers.environmentVariable("ANDROID_UPLOAD_KEYSTORE_PASSWORD").get()
                keyAlias = providers.environmentVariable("ANDROID_UPLOAD_KEY_ALIAS").get()
                keyPassword = providers.environmentVariable("ANDROID_UPLOAD_KEY_PASSWORD").get()
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            if (uploadKeystore != null) signingConfig = signingConfigs.getByName("upload")
        }
    }

    buildFeatures {
        resValues = true
    }

    lint {
        warningsAsErrors = false
        abortOnError = true
    }
}

dependencies {
    implementation(libs.androidbrowserhelper)
}
