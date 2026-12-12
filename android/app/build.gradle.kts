import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The release key lives OUTSIDE this repository (it is public on GitHub). Its properties file —
// storeFile, storePassword, keyAlias, keyPassword — is named by `spaceLab.signing` in
// local.properties, or by the SPACE_LAB_ANDROID_SIGNING environment variable. Without it a
// release build is left unsigned; `assembleDebug` always works.
val signingProperties: Properties? = run {
    val local = Properties()
    rootProject.file("local.properties").takeIf { it.exists() }?.inputStream()?.use(local::load)
    val path = local.getProperty("spaceLab.signing") ?: System.getenv("SPACE_LAB_ANDROID_SIGNING")
    path?.let(::file)?.takeIf { it.exists() }?.let { found -> Properties().apply { found.inputStream().use(::load) } }
}

android {
    namespace = "dev.spacea.lab"
    compileSdk = 34

    defaultConfig {
        applicationId = "dev.spacea.lab"
        minSdk = 24
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
    }

    signingConfigs {
        signingProperties?.let { p ->
            create("release") {
                storeFile = file(p.getProperty("storeFile"))
                storePassword = p.getProperty("storePassword")
                keyAlias = p.getProperty("keyAlias")
                keyPassword = p.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        buildConfig = true
    }
    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("androidx.core:core:1.13.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
