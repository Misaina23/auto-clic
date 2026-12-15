package com.misaina.autolike

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap

class AfreeAutomationModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "AfreeAutomationModule"

    private val knownSocialPackages = listOf(
        Pair("AFREE", "com.around.afree"),
        Pair("TikTok", "com.zhiliaoapp.musically"),
        Pair("TikTok Global", "com.ss.android.ugc.trill"),
        Pair("TikTok Lite", "com.zhiliaoapp.musically.go"),
        Pair("Instagram", "com.instagram.android"),
        Pair("YouTube", "com.google.android.youtube"),
        Pair("Facebook", "com.facebook.katana"),
        Pair("Facebook Lite", "com.facebook.lite"),
        Pair("Kwai", "com.kwai.video"),
        Pair("X", "com.twitter.android")
    )

    @ReactMethod
    fun openAccessibilitySettings() {
        val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(intent)
    }

    @ReactMethod
    fun openOverlayPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(reactContext)) {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:${reactContext.packageName}")
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactContext.startActivity(intent)
        }
    }

    @ReactMethod
    fun openHeartGridOverlay() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(reactContext)) {
            openOverlayPermission()
            return
        }
        val intent = Intent(reactContext, AfreeOverlayService::class.java).apply {
            action = AfreeOverlayService.ACTION_TOGGLE_GRID
        }
        startOverlayService(intent)
    }

    @ReactMethod
    fun startShorts(config: ReadableMap) {
        applyConfig(config)
        ensureOverlayRunning()
        AfreeAccessibilityService.instance?.startShorts()
    }

    @ReactMethod
    fun startVideos(config: ReadableMap) {
        applyConfig(config)
        ensureOverlayRunning()
        AfreeAccessibilityService.instance?.startVideos()
    }

    @ReactMethod
    fun testOneReel(config: ReadableMap) {
        applyConfig(config)
        AfreeAccessibilityService.instance?.testOneReel()
    }

    @ReactMethod
    fun stopAutomation() {
        AfreeAccessibilityService.instance?.stopAutomation()
        reactContext.stopService(Intent(reactContext, AfreeOverlayService::class.java))
    }

    @ReactMethod
    fun resetSessionLikes() {
        val prefs = reactContext.getSharedPreferences(
            AfreeAccessibilityService.PREFS_NAME,
            Context.MODE_PRIVATE
        )
        prefs.edit().putInt("sessionLikes", 0).apply()
        AfreeAccessibilityService.instance?.resetSessionLikes()
    }

    @ReactMethod
    fun getInstalledSocialApps(promise: Promise) {
        val list = Arguments.createArray()
        val pm = reactContext.packageManager
        for ((label, pkg) in knownSocialPackages) {
            val installed = pm.getLaunchIntentForPackage(pkg) != null
            val item = Arguments.createMap().apply {
                putString("label", label)
                putString("packageName", pkg)
                putBoolean("installed", installed)
            }
            list.pushMap(item)
        }
        promise.resolve(list)
    }

    @ReactMethod
    fun getStatus(promise: Promise) {
        val svc = AfreeAccessibilityService.instance
        val prefs = reactContext.getSharedPreferences(
            AfreeAccessibilityService.PREFS_NAME,
            Context.MODE_PRIVATE
        )
        val map = Arguments.createMap().apply {
            putBoolean("accessibilityEnabled", svc != null)
            putBoolean(
                "overlayEnabled",
                Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(reactContext)
            )
            putInt("sessionLikes", svc?.sessionLikes ?: prefs.getInt("sessionLikes", 0))
            putString("mode", svc?.mode?.name ?: "IDLE")
            putInt("heartX", (svc?.heartX ?: prefs.getFloat("heartX", 676f)).toInt())
            putInt("heartY", (svc?.heartY ?: prefs.getFloat("heartY", 984f)).toInt())
        }
        promise.resolve(map)
    }

    private fun applyConfig(config: ReadableMap) {
        val prefs = reactContext.getSharedPreferences(
            AfreeAccessibilityService.PREFS_NAME,
            Context.MODE_PRIVATE
        )
        val editor = prefs.edit()
        if (config.hasKey("packageName")) {
            val pkg = config.getString("packageName") ?: "com.around.afree"
            editor.putString("packageName", pkg)
        }
        if (config.hasKey("heartX")) editor.putFloat("heartX", config.getDouble("heartX").toFloat())
        if (config.hasKey("heartY")) editor.putFloat("heartY", config.getDouble("heartY").toFloat())
        if (config.hasKey("likesLimit")) editor.putInt("likesLimit", config.getInt("likesLimit"))
        if (config.hasKey("shortsBeforeRefresh")) {
            editor.putInt("shortsBeforeRefresh", config.getInt("shortsBeforeRefresh"))
        }
        if (config.hasKey("skipToVideosIfFirstLiked")) {
            editor.putBoolean(
                "skipToVideosIfFirstLiked",
                config.getBoolean("skipToVideosIfFirstLiked")
            )
        }
        if (config.hasKey("alreadyLikedVideosBeforeReopen")) {
            editor.putInt(
                "alreadyLikedVideosBeforeReopen",
                config.getInt("alreadyLikedVideosBeforeReopen")
            )
        }
        editor.apply()
        AfreeAccessibilityService.instance?.loadPrefs()
    }

    private fun ensureOverlayRunning() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(reactContext)) {
            startOverlayService(Intent(reactContext, AfreeOverlayService::class.java))
        }
    }

    private fun startOverlayService(intent: Intent) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            reactContext.startForegroundService(intent)
        } else {
            reactContext.startService(intent)
        }
    }
}
