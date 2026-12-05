package com.fluxsport.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Receptor para mantener vivo el conteo pasivo de pasos sin necesidad de abrir la app:
 *  - Al encender/reiniciar el teléfono (BOOT_COMPLETED) o actualizar la app (MY_PACKAGE_REPLACED)
 *    reprograma el Worker y la alarma nocturna y toma una lectura inmediata.
 *  - Antes de apagarse el teléfono (ACTION_SHUTDOWN) o en la alarma nocturna previa a medianoche
 *    (ACTION_NIGHT_SNAPSHOT) guarda los pasos acumulados del día antes de que cambie la fecha
 *    o se reinicie el contador de hardware.
 */
public class FluxStepsReceiver extends BroadcastReceiver {
    private static final String ACTION_QUICKBOOT_POWEROFF = "android.intent.action.QUICKBOOT_POWEROFF";

    private static boolean isAllowedAction(String action) {
        if (action == null) return false;
        switch (action) {
            case Intent.ACTION_BOOT_COMPLETED:
            case Intent.ACTION_MY_PACKAGE_REPLACED:
            case Intent.ACTION_SHUTDOWN:
            case ACTION_QUICKBOOT_POWEROFF:
            case Intent.ACTION_TIME_CHANGED:
            case Intent.ACTION_TIMEZONE_CHANGED:
            case Intent.ACTION_DATE_CHANGED:
            case FluxStepsHelper.ACTION_NIGHT_SNAPSHOT:
                return true;
            default:
                return false;
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        final String action = intent.getAction();
        if (!isAllowedAction(action)) return;

        final Context appCtx = context.getApplicationContext();
        if (!FluxStepsHelper.isSupported(appCtx) || !FluxStepsHelper.hasPermission(appCtx)) return;
        if (FluxStepsHelper.isPaused(appCtx)) return;

        final boolean shuttingDown = Intent.ACTION_SHUTDOWN.equals(action)
                || ACTION_QUICKBOOT_POWEROFF.equals(action);
        final PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                FluxStepsHelper.snapshot(appCtx);
                if (!shuttingDown) {
                    FluxStepsHelper.scheduleBackgroundTracking(appCtx);
                }
            } catch (Exception ignored) {
            } finally {
                try {
                    pending.finish();
                } catch (Exception ignored) {}
            }
        }).start();
    }
}
