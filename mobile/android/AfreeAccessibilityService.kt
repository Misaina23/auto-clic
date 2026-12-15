package com.misaina.autolike

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Context
import android.content.Intent
import android.graphics.Path
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

enum class AutomationMode { IDLE, SHORTS, VIDEOS }

class AfreeAccessibilityService : AccessibilityService() {

    companion object {
        const val PREFS_NAME = "misaina_prefs"
        var instance: AfreeAccessibilityService? = null
    }

    private val handler = Handler(Looper.getMainLooper())
    var targetPackage: String = "com.around.afree"
    var heartX: Float = 676f
    var heartY: Float = 984f
    var likesLimit: Int = 5000
    var shortsBeforeRefresh: Int = 20
    var skipToVideosIfFirstLiked: Boolean = true
    var alreadyLikedVideosBeforeReopen: Int = 100

    var mode: AutomationMode = AutomationMode.IDLE
    var isPaused: Boolean = false
    var sessionLikes: Int = 0
    private var shortsSinceRefresh: Int = 0
    private var consecutiveLikedVideos: Int = 0

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        loadPrefs()
    }

    override fun onDestroy() {
        savePrefs()
        if (instance === this) instance = null
        super.onDestroy()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Surveille la fenêtre active de l'application cible sélectionnée
    }

    override fun onInterrupt() {
        stopAutomation()
    }

    fun loadPrefs() {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        targetPackage = prefs.getString("packageName", targetPackage) ?: targetPackage
        heartX = prefs.getFloat("heartX", heartX)
        heartY = prefs.getFloat("heartY", heartY)
        likesLimit = prefs.getInt("likesLimit", likesLimit)
        shortsBeforeRefresh = prefs.getInt("shortsBeforeRefresh", shortsBeforeRefresh)
        skipToVideosIfFirstLiked = prefs.getBoolean("skipToVideosIfFirstLiked", skipToVideosIfFirstLiked)
        alreadyLikedVideosBeforeReopen = prefs.getInt("alreadyLikedVideosBeforeReopen", alreadyLikedVideosBeforeReopen)
        sessionLikes = prefs.getInt("sessionLikes", sessionLikes)
    }

    fun savePrefs() {
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
            .putString("packageName", targetPackage)
            .putFloat("heartX", heartX)
            .putFloat("heartY", heartY)
            .putInt("likesLimit", likesLimit)
            .putInt("shortsBeforeRefresh", shortsBeforeRefresh)
            .putBoolean("skipToVideosIfFirstLiked", skipToVideosIfFirstLiked)
            .putInt("alreadyLikedVideosBeforeReopen", alreadyLikedVideosBeforeReopen)
            .putInt("sessionLikes", sessionLikes)
            .apply()
    }

    fun updateCoordinates(x: Float, y: Float) {
        heartX = x
        heartY = y
        savePrefs()
    }

    fun resetSessionLikes() {
        sessionLikes = 0
        shortsSinceRefresh = 0
        consecutiveLikedVideos = 0
        savePrefs()
    }

    fun startShorts() {
        loadPrefs()
        mode = AutomationMode.SHORTS
        isPaused = false
        shortsSinceRefresh = 0
        launchTargetApp()
        scheduleNextStep(1500L)
    }

    fun startVideos() {
        loadPrefs()
        mode = AutomationMode.VIDEOS
        isPaused = false
        consecutiveLikedVideos = 0
        launchTargetApp()
        scheduleNextStep(1500L)
    }

    fun stopAutomation() {
        mode = AutomationMode.IDLE
        isPaused = false
        handler.removeCallbacksAndMessages(null)
        savePrefs()
    }

    fun testOneReel() {
        loadPrefs()
        launchTargetApp()
        waitAndTapSingleReel(attemptsLeft = 15)
    }

    private fun waitAndTapSingleReel(attemptsLeft: Int) {
        handler.postDelayed({
            val root = rootInActiveWindow
            if (root != null && root.packageName?.toString() == targetPackage) {
                if (!isHeartSelected(root)) {
                    performLikeGesture(root) {
                        sessionLikes += 1
                        savePrefs()
                    }
                }
            } else if (attemptsLeft > 0) {
                waitAndTapSingleReel(attemptsLeft - 1)
            }
        }, 450L)
    }

    fun togglePause() {
        isPaused = !isPaused
        if (!isPaused && mode != AutomationMode.IDLE) {
            scheduleNextStep(800L)
        }
    }

    fun reopenTargetApp() {
        val intent = packageManager.getLaunchIntentForPackage(targetPackage)
        intent?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        if (intent != null) startActivity(intent)
    }

    private fun launchTargetApp() {
        val intent = packageManager.getLaunchIntentForPackage(targetPackage)
        intent?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (intent != null) startActivity(intent)
    }

    private fun scheduleNextStep(delayMs: Long) {
        handler.removeCallbacksAndMessages(null)
        if (mode == AutomationMode.IDLE || isPaused) return
        handler.postDelayed({ runTick() }, delayMs)
    }

    private fun runTick() {
        if (mode == AutomationMode.IDLE || isPaused) return
        if (likesLimit > 0 && sessionLikes >= likesLimit) {
            stopAutomation()
            return
        }

        val root = rootInActiveWindow
        if (root == null || root.packageName?.toString() != targetPackage) {
            scheduleNextStep(900L)
            return
        }

        if (mode == AutomationMode.SHORTS) {
            handleShortsStep(root)
        } else if (mode == AutomationMode.VIDEOS) {
            handleVideosStep(root)
        }
    }

    private fun handleShortsStep(root: AccessibilityNodeInfo) {
        val alreadyLiked = isHeartSelected(root)
        if (!alreadyLiked) {
            performLikeGesture(root) {
                sessionLikes += 1
                savePrefs()
            }
        }

        shortsSinceRefresh += 1
        val dm = resources.displayMetrics
        if (shortsBeforeRefresh > 0 && shortsSinceRefresh >= shortsBeforeRefresh) {
            shortsSinceRefresh = 0
            // Swipe vers le bas pour actualiser le flux Shorts/Reels
            performSwipe(
                dm.widthPixels * 0.5f,
                dm.heightPixels * 0.26f,
                dm.widthPixels * 0.5f,
                dm.heightPixels * 0.78f
            )
            handler.postDelayed({
                val refreshedRoot = rootInActiveWindow
                if (skipToVideosIfFirstLiked && refreshedRoot != null && isHeartSelected(refreshedRoot)) {
                    mode = AutomationMode.VIDEOS
                    consecutiveLikedVideos = 0
                    tapVideosTab(dm.widthPixels, dm.heightPixels)
                }
                scheduleNextStep(1500L)
            }, 1600L)
            return
        }

        handler.postDelayed({
            performSwipe(
                dm.widthPixels * 0.5f,
                dm.heightPixels * 0.80f,
                dm.widthPixels * 0.5f,
                dm.heightPixels * 0.20f
            )
            scheduleNextStep(1350L)
        }, 700L)
    }

    private fun handleVideosStep(root: AccessibilityNodeInfo) {
        val dm = resources.displayMetrics
        val alreadyLiked = isHeartSelected(root)
        if (!alreadyLiked) {
            consecutiveLikedVideos = 0
            performLikeGesture(root) {
                sessionLikes += 1
                savePrefs()
            }
        } else {
            consecutiveLikedVideos += 1
        }

        if (alreadyLikedVideosBeforeReopen > 0 && consecutiveLikedVideos >= alreadyLikedVideosBeforeReopen) {
            consecutiveLikedVideos = 0
            reopenTargetApp()
            handler.postDelayed({
                val reopenedRoot = rootInActiveWindow
                if (reopenedRoot != null && isHeartSelected(reopenedRoot)) {
                    mode = AutomationMode.SHORTS
                    shortsSinceRefresh = 0
                }
                scheduleNextStep(1600L)
            }, 2200L)
            return
        }

        handler.postDelayed({
            performSwipe(
                dm.widthPixels * 0.5f,
                dm.heightPixels * 0.74f,
                dm.widthPixels * 0.5f,
                dm.heightPixels * 0.28f
            )
            scheduleNextStep(1500L)
        }, 750L)
    }

    private fun performLikeGesture(root: AccessibilityNodeInfo, onSuccess: () -> Unit) {
        if (heartX > 0f && heartY > 0f) {
            val dm = resources.displayMetrics
            val clampedX = heartX.coerceIn(1f, (dm.widthPixels - 1).coerceAtLeast(1).toFloat())
            val clampedY = heartY.coerceIn(1f, (dm.heightPixels - 1).coerceAtLeast(1).toFloat())
            performTap(clampedX, clampedY, onSuccess)
            return
        }

        val likeNode = findUnlikedButtonNode(root)
        if (likeNode != null) {
            val bounds = Rect()
            likeNode.getBoundsInScreen(bounds)
            if (!bounds.isEmpty) {
                performTap(bounds.exactCenterX(), bounds.exactCenterY(), onSuccess)
                return
            }
            if (likeNode.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                onSuccess()
            }
        }
    }

    private fun findUnlikedButtonNode(node: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val desc = node.contentDescription?.toString()?.lowercase() ?: ""
        val text = node.text?.toString()?.lowercase() ?: ""
        val viewId = node.viewIdResourceName?.lowercase() ?: ""
        val looksLikeButton =
            desc == "like" ||
            desc == "j'aime" ||
            desc.contains("aimer") ||
            desc.contains("like video") ||
            desc.contains("like this") ||
            viewId.contains("like") ||
            viewId.contains("heart") ||
            text == "j'aime" ||
            text == "like"

        if (looksLikeButton && node.isClickable && !node.isSelected && !node.isChecked) {
            return node
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val match = findUnlikedButtonNode(child)
            if (match != null) return match
        }
        return null
    }

    private fun isHeartSelected(node: AccessibilityNodeInfo): Boolean {
        val desc = node.contentDescription?.toString()?.lowercase() ?: ""
        val text = node.text?.toString()?.lowercase() ?: ""
        val viewId = node.viewIdResourceName?.lowercase() ?: ""

        val explicitlyUnlikes =
            desc.contains("unlike") ||
            desc.contains("je n'aime plus") ||
            desc.contains("retirer") ||
            desc.contains("remove like") ||
            desc.contains("vous avez aimé") ||
            desc.contains("liked") ||
            text.contains("vous aimez") ||
            text == "aimé"

        if (explicitlyUnlikes) {
            return true
        }

        val isLikeControl =
            desc.contains("like") ||
            desc.contains("j'aime") ||
            desc.contains("aimé") ||
            desc.contains("heart") ||
            desc.contains("pouce") ||
            desc.contains("thumb") ||
            viewId.contains("like") ||
            viewId.contains("heart")

        if ((node.isSelected || node.isChecked) && isLikeControl) {
            return true
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            if (isHeartSelected(child)) return true
        }
        return false
    }

    private fun tapVideosTab(width: Int, height: Int) {
        performTap(width * 0.50f, height * 0.94f)
    }

    fun performTap(x: Float, y: Float, callback: (() -> Unit)? = null) {
        val path = Path().apply { moveTo(x, y) }
        val stroke = GestureDescription.StrokeDescription(path, 0L, 45L)
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        dispatchGesture(gesture, object : GestureResultCallback() {
            override fun onCompleted(gestureDescription: GestureDescription?) {
                callback?.invoke()
            }
        }, null)
    }

    private fun performSwipe(startX: Float, startY: Float, endX: Float, endY: Float) {
        val dm = resources.displayMetrics
        val maxX = (dm.widthPixels - 1).coerceAtLeast(1).toFloat()
        val maxY = (dm.heightPixels - 1).coerceAtLeast(1).toFloat()
        val path = Path().apply {
            moveTo(startX.coerceIn(1f, maxX), startY.coerceIn(1f, maxY))
            lineTo(endX.coerceIn(1f, maxX), endY.coerceIn(1f, maxY))
        }
        val stroke = GestureDescription.StrokeDescription(path, 0L, 280L)
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        dispatchGesture(gesture, null, null)
    }
}
