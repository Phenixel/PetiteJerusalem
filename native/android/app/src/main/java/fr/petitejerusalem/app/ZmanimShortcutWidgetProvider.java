package fr.petitejerusalem.app;

import android.content.Context;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

/**
 * Raccourci « Prochain horaire » : l'heure du prochain zman, en grand, et rien
 * d'autre ; son nom en dessous dit seulement de quelle heure il s'agit.
 *
 * Il lit le même payload que le widget « Horaires » et se replanifie comme
 * lui, à chaque zman passé et quand l'entrée de Chabbat passe devant (voir
 * ZmanimPayload.next). Pendant Android du ZmanimShortcutWidget d'iOS.
 */
public class ZmanimShortcutWidgetProvider extends PjWidgetProvider {

    @Override
    protected String tickAction() {
        return "fr.petitejerusalem.app.widget.ZMANIM_SHORTCUT_TICK";
    }

    @Override
    protected int alarmRequestCode() {
        return 701;
    }

    @Override
    protected int clickRequestCode() {
        return 702;
    }

    @Override
    protected String clickUrl() {
        return "https://petite-jerusalem.fr/horaires";
    }

    @Override
    protected boolean responsive() {
        return true;
    }

    /**
     * The size of the time, in dp: as large as the tile allows once the
     * name under it has its line, and "10:40" kept whole across the width.
     * 0 when the launcher gave no size: the template's 42sp then stays.
     */
    static float timeSizeDp(Size size, float fontScale) {
        if (size.widthDp <= 0 || size.heightDp <= 0) return 0;
        // 10dp of padding on each side; the name, 11sp, takes a 15sp line.
        float byHeight = (size.heightDp - 20 - 15 * fontScale) / 1.2f;
        float byWidth = (size.widthDp - 20) / 3.1f;
        return clamp(Math.min(byHeight, byWidth), 28, 84);
    }

    @Override
    protected Rendered render(Context context, Size size) {
        RemoteViews views =
            new RemoteViews(context.getPackageName(), R.layout.widget_zmanim_shortcut);
        views.setOnClickPendingIntent(R.id.pj_zmanim_root, openAppIntent(context));

        ZmanimPayload payload = ZmanimPayload.load(context);
        if (payload == null) {
            showMessage(views, context.getString(R.string.pj_widget_open_app));
            return new Rendered(views, 0);
        }

        long now = System.currentTimeMillis();
        ZmanimPayload.Line next = payload.next(now);
        if (next == null) {
            // Fenêtre d'une semaine épuisée : l'app n'a pas été rouverte.
            showMessage(views, payload.stale);
            return new Rendered(views, 0);
        }

        views.setViewVisibility(R.id.pj_zmanim_message, View.GONE);
        views.setViewVisibility(R.id.pj_zmanim_time, View.VISIBLE);
        views.setViewVisibility(R.id.pj_zmanim_label, View.VISIBLE);
        views.setTextViewText(R.id.pj_zmanim_time, next.time);
        float timeSize = timeSizeDp(size, fontScale(context));
        if (timeSize > 0) {
            views.setTextViewTextSize(R.id.pj_zmanim_time, TypedValue.COMPLEX_UNIT_DIP, timeSize);
        }
        views.setTextColor(R.id.pj_zmanim_time, parseAccent(payload.accent));
        views.setTextViewText(R.id.pj_zmanim_label, next.label);
        return new Rendered(views, payload.refreshAt(now));
    }

    /** Le repli : le message prend toute la tuile, l'heure s'efface. */
    private void showMessage(RemoteViews views, String message) {
        views.setViewVisibility(R.id.pj_zmanim_time, View.GONE);
        views.setViewVisibility(R.id.pj_zmanim_label, View.GONE);
        views.setViewVisibility(R.id.pj_zmanim_message, View.VISIBLE);
        views.setTextViewText(R.id.pj_zmanim_message, message);
    }
}
