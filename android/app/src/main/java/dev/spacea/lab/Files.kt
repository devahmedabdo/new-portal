package dev.spacea.lab

import android.content.ContentValues
import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.annotation.RequiresApi

object Files {
    /** Into Downloads/Space Lab, where the Files app shows it — no permission needed from Android 10. */
    @RequiresApi(Build.VERSION_CODES.Q)
    fun saveToDownloads(context: Context, fileName: String, mime: String, bytes: ByteArray): Uri? {
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
            put(MediaStore.MediaColumns.MIME_TYPE, mime)
            put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/Space Lab")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return null
        return try {
            resolver.openOutputStream(uri)?.use { it.write(bytes) } ?: throw IllegalStateException("no stream")
            values.clear()
            values.put(MediaStore.MediaColumns.IS_PENDING, 0)
            resolver.update(uri, values, null, null)
            uri
        } catch (_: Exception) {
            resolver.delete(uri, null, null)
            null
        }
    }
}

/** A small bar at the bottom — "Saved to Downloads · Open" — that goes by itself. */
class Notice(context: Context) {
    private val density = context.resources.displayMetrics.density
    private val text = TextView(context)
    private val action = TextView(context)
    val view = LinearLayout(context)
    private var hideLater: Runnable? = null

    init {
        view.orientation = LinearLayout.HORIZONTAL
        view.gravity = Gravity.CENTER_VERTICAL
        view.setPadding(dp(18), dp(12), dp(10), dp(12))
        view.background = GradientDrawable().apply {
            cornerRadius = dp(16).toFloat()
            setColor(Color.parseColor("#171717"))
        }
        view.elevation = dp(8).toFloat()
        view.visibility = View.GONE
        text.setTextColor(Color.WHITE)
        text.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        text.maxLines = 2
        action.setTextColor(Color.parseColor("#33C98D"))
        action.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        action.paint.isFakeBoldText = true
        action.setPadding(dp(14), dp(6), dp(10), dp(6))
        view.addView(text, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        view.addView(action)
    }

    fun layoutParams() = FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT).apply {
        gravity = Gravity.BOTTOM
        setMargins(dp(16), 0, dp(16), dp(20))
    }

    fun show(message: String, actionLabel: String?, onAction: (() -> Unit)?) {
        text.text = message
        action.text = actionLabel ?: ""
        action.visibility = if (actionLabel != null) View.VISIBLE else View.GONE
        action.setOnClickListener {
            onAction?.invoke()
            hide()
        }
        hideLater?.let(view::removeCallbacks)
        view.animate().cancel()
        view.alpha = 0f
        view.translationY = dp(16).toFloat()
        view.visibility = View.VISIBLE
        view.animate().alpha(1f).translationY(0f).setDuration(220).start()
        hideLater = Runnable { hide() }.also { view.postDelayed(it, 7000) }
    }

    private fun hide() {
        view.animate().alpha(0f).translationY(dp(16).toFloat()).setDuration(200).withEndAction { view.visibility = View.GONE }.start()
    }

    private fun dp(value: Int) = (value * density).toInt()
}
