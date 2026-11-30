package com.exclusive.ai

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.IBinder

class TermuxBridgeService : Service() {

    companion object {
        private const val CHANNEL_ID = "exclusive_termux_runtime"
        private const val NOTIFICATION_ID = 1042
        private const val TERMUX_PACKAGE = "com.termux"
        private const val TERMUX_SERVICE = "com.termux.app.RunCommandService"
        private const val ACTION_RUN_COMMAND = "com.termux.RUN_COMMAND"
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        val notification = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
                .setContentTitle("EXCLUSIVE Local Runtime")
                .setContentText("Connected to Termux loopback bridge (127.0.0.1:4789)")
                .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
                .build()
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
                .setContentTitle("EXCLUSIVE Local Runtime")
                .setContentText("Connected to Termux loopback bridge (127.0.0.1:4789)")
                .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
                .build()
        }
        startForeground(NOTIFICATION_ID, notification)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        launchTermuxBridgeInBackground()
        return START_STICKY
    }

    private fun launchTermuxBridgeInBackground() {
        val runIntent = Intent().apply {
            setClassName(TERMUX_PACKAGE, TERMUX_SERVICE)
            action = ACTION_RUN_COMMAND
            putExtra(
                "com.termux.RUN_COMMAND_PATH",
                "/data/data/com.termux/files/usr/bin/bash"
            )
            putExtra(
                "com.termux.RUN_COMMAND_ARGUMENTS",
                arrayOf("-lc", "pgrep -f exclusive_bridge.mjs >/dev/null || nohup node ~/.exclusive/exclusive_bridge.mjs >/dev/null 2>&1 &")
            )
            putExtra("com.termux.RUN_COMMAND_BACKGROUND", true)
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(runIntent)
            } else {
                startService(runIntent)
            }
        } catch (_: Exception) {
            // Termux may not be installed or allow-external-apps may be disabled;
            // Developer Studio UI surfaces clear setup guidance when 127.0.0.1:4789/health is unreachable.
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "EXCLUSIVE Local Runtime",
                NotificationManager.IMPORTANCE_LOW
            )
            val manager = getSystemService(NotificationManager::class.java)
            manager?.createNotificationChannel(channel)
        }
    }
}
