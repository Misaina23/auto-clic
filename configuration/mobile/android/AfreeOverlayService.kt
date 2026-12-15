package com.misaina.autolike

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.os.Build
import android.os.IBinder
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView

class AfreeOverlayService : Service() {

    companion object {
        const val ACTION_TOGGLE_GRID = "com.misaina.autolike.ACTION_TOGGLE_GRID"
        private const val CHANNEL_ID = "misaina_overlay_channel"
        private const val NOTIF_ID = 1001
    }

    private lateinit var windowManager: WindowManager
    private var overlayView: View? = null
    private var gridView: View? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        startForegroundOverlayNotification()
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        showFloatingBar()
    }

    private fun startForegroundOverlayNotification() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "MISAINA Auto Like",
                NotificationManager.IMPORTANCE_LOW
            )
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
            val notification = Notification.Builder(this, CHANNEL_ID)
                .setContentTitle("MISAINA Auto Like")
                .setContentText("Contrôle flottant actif")
                .setSmallIcon(android.R.drawable.ic_menu_compass)
                .setOngoing(true)
                .build()
            startForeground(NOTIF_ID, notification)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_TOGGLE_GRID) {
            toggleHeartGridOverlay()
        }
        return START_STICKY
    }

    private fun overlayLayoutType(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

    private fun showFloatingBar() {
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(0xEE17253D.toInt())
            setPadding(12, 8, 12, 8)
        }

        val btnStop = Button(this).apply {
            text = "Arrêter"
            textSize = 11f
            setTextColor(Color.WHITE)
            setBackgroundColor(0xFFDC2626.toInt())
            setOnClickListener {
                AfreeAccessibilityService.instance?.stopAutomation()
                stopSelf()
            }
        }
        val btnPause = Button(this).apply {
            text = "Pause"
            textSize = 11f
            setTextColor(Color.WHITE)
            setBackgroundColor(0xFF334155.toInt())
            setOnClickListener {
                val svc = AfreeAccessibilityService.instance ?: return@setOnClickListener
                svc.togglePause()
                text = if (svc.isPaused) "Reprendre" else "Pause"
            }
        }
        val btnSwitch = Button(this).apply {
            text = "Vidéos"
            textSize = 11f
            setTextColor(Color.WHITE)
            setBackgroundColor(0xFFF25C2A.toInt())
            setOnClickListener {
                val svc = AfreeAccessibilityService.instance ?: return@setOnClickListener
                if (svc.mode == AutomationMode.SHORTS) {
                    text = "Shorts"
                    svc.startVideos()
                } else {
                    text = "Vidéos"
                    svc.startShorts()
                }
            }
        }
        val btnReopen = Button(this).apply {
            text = "Rouvrir"
            textSize = 11f
            setTextColor(Color.WHITE)
            setBackgroundColor(0xFF334155.toInt())
            setOnClickListener { AfreeAccessibilityService.instance?.reopenTargetApp() }
        }
        val btnGrid = Button(this).apply {
            text = "Grille"
            textSize = 11f
            setTextColor(Color.WHITE)
            setBackgroundColor(0xFF334155.toInt())
            setOnClickListener { toggleHeartGridOverlay() }
        }
        val btnClose = Button(this).apply {
            text = "X"
            textSize = 11f
            setTextColor(Color.WHITE)
            setBackgroundColor(0xFF1E293B.toInt())
            setOnClickListener { stopSelf() }
        }

        layout.addView(btnStop)
        layout.addView(btnPause)
        layout.addView(btnSwitch)
        layout.addView(btnReopen)
        layout.addView(btnGrid)
        layout.addView(btnClose)

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayLayoutType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.END
            x = 16
            y = 96
        }

        overlayView = layout
        windowManager.addView(layout, params)
    }

    private fun toggleHeartGridOverlay() {
        gridView?.let {
            windowManager.removeView(it)
            gridView = null
            return
        }

        val prefs = getSharedPreferences(AfreeAccessibilityService.PREFS_NAME, Context.MODE_PRIVATE)
        var pickedX = AfreeAccessibilityService.instance?.heartX ?: prefs.getFloat("heartX", 676f)
        var pickedY = AfreeAccessibilityService.instance?.heartY ?: prefs.getFloat("heartY", 984f)

        val container = FrameLayout(this)
        val coordLabel = TextView(this).apply {
            text = "X=${pickedX.toInt()} px · Y=${pickedY.toInt()} px"
            textSize = 13f
            setTextColor(Color.WHITE)
            setBackgroundColor(0xCC17253D.toInt())
            setPadding(24, 14, 24, 14)
        }

        val canvasView = object : View(this) {
            private val gridPaint = Paint().apply {
                color = 0x55FFFFFF
                strokeWidth = 2f
            }
            private val ringPaint = Paint().apply {
                color = 0xFFF25C2A.toInt()
                style = Paint.Style.STROKE
                strokeWidth = 6f
                isAntiAlias = true
            }
            private val dotPaint = Paint().apply {
                color = 0xFFE12D39.toInt()
                style = Paint.Style.FILL
                isAntiAlias = true
            }

            override fun onDraw(canvas: Canvas) {
                super.onDraw(canvas)
                canvas.drawColor(0x440F172A)
                val step = 120f
                var x = step
                while (x < width) {
                    canvas.drawLine(x, 0f, x, height.toFloat(), gridPaint)
                    x += step
                }
                var y = step
                while (y < height) {
                    canvas.drawLine(0f, y, width.toFloat(), y, gridPaint)
                    y += step
                }
                canvas.drawCircle(pickedX, pickedY, 34f, ringPaint)
                canvas.drawCircle(pickedX, pickedY, 10f, dotPaint)
            }

            override fun onTouchEvent(event: MotionEvent): Boolean {
                if (event.action == MotionEvent.ACTION_DOWN || event.action == MotionEvent.ACTION_MOVE) {
                    pickedX = event.rawX
                    pickedY = event.rawY
                    coordLabel.text = "X=${pickedX.toInt()} px · Y=${pickedY.toInt()} px"
                    invalidate()
                }
                return true
            }
        }

        container.addView(
            canvasView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )

        val topParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.TOP or Gravity.CENTER_HORIZONTAL
        ).apply { topMargin = 80 }
        container.addView(coordLabel, topParams)

        val actionsRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(24, 16, 24, 36)
        }
        val btnCancel = Button(this).apply {
            text = "Annuler"
            setTextColor(Color.WHITE)
            setBackgroundColor(0xFF1E293B.toInt())
            setOnClickListener {
                windowManager.removeView(container)
                gridView = null
            }
        }
        val btnSave = Button(this).apply {
            text = "Valider"
            setTextColor(Color.WHITE)
            setBackgroundColor(0xFFF25C2A.toInt())
            setOnClickListener {
                prefs.edit()
                    .putFloat("heartX", pickedX)
                    .putFloat("heartY", pickedY)
                    .apply()
                AfreeAccessibilityService.instance?.updateCoordinates(pickedX, pickedY)
                windowManager.removeView(container)
                gridView = null
            }
        }
        val btnLp = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
            marginEnd = 12
        }
        val saveLp = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        actionsRow.addView(btnCancel, btnLp)
        actionsRow.addView(btnSave, saveLp)

        val bottomParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM
        )
        container.addView(actionsRow, bottomParams)

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            overlayLayoutType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        )
        gridView = container
        windowManager.addView(container, params)
    }

    override fun onDestroy() {
        gridView?.let { windowManager.removeView(it) }
        overlayView?.let { windowManager.removeView(it) }
        super.onDestroy()
    }
}
